declare global {
    interface Window {
        Netstat: typeof Netstat;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

type NetworkInterface = {
    iface: string;
    operstate: string;
    internal: boolean;
    ip4: string;
    mac: string;
};

export class Netstat {
    declare parent: HTMLElement;
    declare offline: boolean;
    declare lastconn: { finished: boolean };
    declare iface: string | null;
    declare failedAttempts: Record<string, number>;
    declare runsBeforeGeoIPUpdate: number;
    declare _pollCount: number;
    declare internalIPv4: string;
    declare ipinfo: { ip: string; geo: unknown };
    declare _lastPing: number | undefined;
    declare _lastPingOffline: boolean;
    declare infoUpdater: number;

    constructor(parentId: string) {
        if (!parentId) throw new Error("Missing parameters");

        // Create DOM
        this.parent = document.getElementById(parentId) as HTMLElement;
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this.parent.innerHTML += `<div id="mod_netstat">
            <div id="mod_netstat_inner">
                <h1>NETWORK STATUS<i id="mod_netstat_iname"></i></h1>
                <div id="mod_netstat_innercontainer">
                    <div>
                        <h1>STATE</h1>
                        <h2>UNKNOWN</h2>
                    </div>
                    <div>
                        <h1>IPv4</h1>
                        <h2>--.--.--.--</h2>
                    </div>
                    <div>
                        <h1>PING</h1>
                        <h2>--ms</h2>
                    </div>
                </div>
            </div>
        </div>`;

        this.offline = false;
        this.lastconn = { finished: false }; // Prevent geoip lookup attempt until maxminddb is loaded
        this.iface = null;
        this.failedAttempts = {};
        this.runsBeforeGeoIPUpdate = 0;
        this._pollCount = 0;

        // Init updaters
        this.updateInfo();
        this.infoUpdater = pollWhileVisible(() => {
            this.updateInfo();
        }, 2000);
    }
    // GeoIP lives in main (edex.geo). lookup() returns the location
    // object for an IP (or null); ready() reports whether the
    // MaxMind reader is loaded. lastconn.finished means the DB is
    // ready (as before).
    async geoLookup(ip: string): Promise<unknown> {
        try {
            return await window.edex.geo.lookup(ip);
        } catch {
            return null;
        }
    }
    async updateInfo(): Promise<void> {
        if (document.hidden) return;
        // The GeoIP DB loads lazily in main; poll its readiness until
        // the first successful check, exactly like the old
        // geolite2.open() callback set lastconn.finished.
        if (!this.lastconn.finished) {
            this.lastconn.finished = await window.edex.geo.ready();
        }
        window.si.networkInterfaces().then(async (data: NetworkInterface[]) => {
            let offline = false;

            let net = data[0] as NetworkInterface;
            let netID = 0;

            if (typeof window.settings.iface === "string") {
                while (net.iface !== window.settings.iface) {
                    netID++;
                    if (data[netID]) {
                        net = data[netID] as NetworkInterface;
                    } else {
                        // No detected interface has the custom iface name, fallback to automatic detection on next loop
                        window.settings.iface = false;
                        return false;
                    }
                }
            } else {
                // Find the first external, IPv4 connected networkInterface that has a MAC address set

                while (net.operstate !== "up" || net.internal === true || net.ip4 === "" || net.mac === "") {
                    netID++;
                    if (data[netID]) {
                        net = data[netID] as NetworkInterface;
                    } else {
                        // No external connection!
                        this.iface = null;
                        (document.getElementById("mod_netstat_iname") as HTMLElement).innerText =
                            "Interface: (offline)";

                        this.offline = true;
                        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                        (
                            document.querySelector("#mod_netstat_innercontainer > div:first-child > h2") as HTMLElement
                        ).innerHTML = "OFFLINE";
                        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                        (
                            document.querySelector("#mod_netstat_innercontainer > div:nth-child(2) > h2") as HTMLElement
                        ).innerHTML = "--.--.--.--";
                        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                        (
                            document.querySelector("#mod_netstat_innercontainer > div:nth-child(3) > h2") as HTMLElement
                        ).innerHTML = "--ms";
                        break;
                    }
                }
            }

            if (net.ip4 !== this.internalIPv4) this.runsBeforeGeoIPUpdate = 0;

            this.iface = net.iface;
            this.internalIPv4 = net.ip4;
            (document.getElementById("mod_netstat_iname") as HTMLElement).innerText = "Interface: " + net.iface;

            if (net.ip4 !== "127.0.0.1") {
                if (
                    window.settings.externalIpLookup !== false &&
                    this.runsBeforeGeoIPUpdate === 0 &&
                    this.lastconn.finished
                ) {
                    try {
                        const ip = await window.edex.net.getExternalIp(net.ip4);
                        const geo = await this.geoLookup(ip);
                        // A null geo (private/IPv6-without-record IP)
                        // is not an error: show the IP anyway and back
                        // off like a success, instead of throwing and
                        // retrying (and logging) every poll.
                        this.ipinfo = { ip, geo };

                        (
                            document.querySelector("#mod_netstat_innercontainer > div:nth-child(2) > h2") as HTMLElement
                        ).textContent = ip;

                        this.runsBeforeGeoIPUpdate = 10;
                    } catch (e) {
                        const attempts = (this.failedAttempts[String(e)] || 0) + 1;
                        this.failedAttempts[String(e)] = attempts;
                        if (attempts > 2) return false;
                        console.warn(e);
                        window.edex.log.log("note", "NetStat: Error parsing data from myexternalip.com");
                        window.edex.log.log("debug", `Error: ${e}`);
                    }
                } else if (this.runsBeforeGeoIPUpdate !== 0) {
                    this.runsBeforeGeoIPUpdate = this.runsBeforeGeoIPUpdate - 1;
                }

                // Ping at 4s, not every 2s poll: it is a TCP
                // connect + IPC round trip for a label that
                // changes slowly. Offline state still refreshes
                // on the ping cadence; interface/IP at 2s.
                this._pollCount++;
                let p: number | undefined;
                if (this._pollCount % 2 === 0 && this._lastPing !== undefined) {
                    offline = this._lastPingOffline === true;
                    p = this._lastPing;
                } else {
                    p = (await window.edex.net.ping(window.settings.pingAddr || "1.1.1.1", 80, net.ip4).catch(() => {
                        offline = true;
                    })) as number | undefined;
                    this._lastPing = p;
                    this._lastPingOffline = offline;
                }

                this.offline = offline;
                if (offline) {
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    (
                        document.querySelector("#mod_netstat_innercontainer > div:first-child > h2") as HTMLElement
                    ).innerHTML = "OFFLINE";
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    (
                        document.querySelector("#mod_netstat_innercontainer > div:nth-child(2) > h2") as HTMLElement
                    ).innerHTML = "--.--.--.--";
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    (
                        document.querySelector("#mod_netstat_innercontainer > div:nth-child(3) > h2") as HTMLElement
                    ).innerHTML = "--ms";
                } else {
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    (
                        document.querySelector("#mod_netstat_innercontainer > div:first-child > h2") as HTMLElement
                    ).innerHTML = "ONLINE";
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    (
                        document.querySelector("#mod_netstat_innercontainer > div:nth-child(3) > h2") as HTMLElement
                    ).innerHTML = Math.round(p as number) + "ms";
                }
            }
        });
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `Netstat` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.Netstat = Netstat;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        Netstat,
    };
}
