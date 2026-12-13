// Net namespace of the window.edex bridge: external-IP lookup and
// connectivity ping, both pinned to configured/local addresses.
import * as https from "node:https";
import * as net from "node:net";
import * as os from "node:os";
import type { BridgeContext } from "./context.js";

export function registerNet(ctx: BridgeContext): void {
    const { ipc, handle, readSettingsSync, reject } = ctx;
    // net: mirrors Netstat (renderer) — same myexternalip.com request and
    // TCP-connect ping with process.hrtime(), same 1900ms timeout.
    // localAddress must be one of this machine's interface
    // addresses, the external-IP response is status/size validated, and
    // ping may only target the configured pingAddr (or the default) on
    // port 80 — it is a connectivity check, not a LAN probe.
    const netHttpsAgent = new https.Agent({ keepAlive: false, maxSockets: 10 });
    function requireLocalAddress(localAddress: unknown): string {
        if (typeof localAddress !== "string" || net.isIP(localAddress) === 0) {
            reject("localAddress must be an IP address");
        }
        const known = Object.values(os.networkInterfaces())
            .flat()
            .some((iface) => iface && iface.address === localAddress);
        if (!known) reject("localAddress is not a local interface address");
        return localAddress as string;
    }
    handle(ipc, "edex:net:getExternalIp", async (e, localAddress) => {
        if (readSettingsSync().externalIpLookup === false) {
            reject("external IP lookup disabled in settings");
        }
        const local = requireLocalAddress(localAddress);
        return new Promise<string>((resolve, rejectPromise) => {
            const req = https.get(
                {
                    host: "myexternalip.com",
                    port: 443,
                    path: "/json",
                    localAddress: local,
                    agent: netHttpsAgent,
                    timeout: 5000,
                },
                (res) => {
                    if (res.statusCode !== 200) {
                        res.resume();
                        rejectPromise(new Error(`myexternalip.com returned HTTP ${res.statusCode}`));
                        return;
                    }
                    const chunks: Buffer[] = [];
                    let size = 0;
                    res.on("data", (chunk) => {
                        size += chunk.length;
                        if (size > 64 * 1024) {
                            req.destroy(new Error("external IP response too large"));
                            return;
                        }
                        chunks.push(chunk);
                    });
                    res.on("end", () => {
                        try {
                            const ip = JSON.parse(Buffer.concat(chunks).toString("utf-8")).ip;
                            if (typeof ip !== "string" || net.isIP(ip) === 0) {
                                throw new Error("external IP response is not an IP address");
                            }
                            resolve(ip);
                        } catch (err) {
                            rejectPromise(err);
                        }
                    });
                }
            );
            req.on("timeout", () => req.destroy(new Error("external IP request timed out")));
            req.on("error", rejectPromise);
        });
    });
    handle(ipc, "edex:net:ping", async (e, target, port, localAddress) => {
        const configured = readSettingsSync().pingAddr || "1.1.1.1";
        if (target !== configured && target !== "1.1.1.1") {
            reject("ping target must be the configured pingAddr");
        }
        if (port !== 80) reject("ping port must be 80");
        const local = requireLocalAddress(localAddress);
        const pingTarget = target as string;
        const pingPort = port as number;
        const family = net.isIP(pingTarget) || net.isIP(local);
        return new Promise<number>((resolve, rejectPromise) => {
            const s = new net.Socket();
            const start = process.hrtime();
            s.connect({ port: pingPort, host: pingTarget, localAddress: local, family }, () => {
                const timeArr = process.hrtime(start);
                resolve((timeArr[0] * 1e9 + timeArr[1]) / 1e6);
                s.destroy();
            });
            s.on("error", (err) => {
                s.destroy();
                rejectPromise(err);
            });
            s.setTimeout(1900, () => {
                s.destroy();
                rejectPromise(new Error("Socket timeout"));
            });
        });
    });
}
