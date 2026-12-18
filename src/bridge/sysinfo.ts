// Sysinfo namespace of the window.edex bridge: on-demand calls
// plus the aggregated-poll subscription controls. The service
// (src/main/sysinfo.ts) owns polling and pushes diffs on
// edex:sysinfo:update; boot's startSysinfo hook creates it and
// registers this bridge. This module only forwards, preserving
// the preload surface.
import { invoke, send } from "./context.js";
import type { BridgeContext, SysinfoLike } from "./context.js";

export function registerSysinfoBridge(ctx: BridgeContext, service: SysinfoLike): void {
    void ctx;
    invoke("sysinfo", "call", (type, ...args) => service.call(type, ...args));
    send("sysinfo", "subscribe", () => service.subscribe());
    send("sysinfo", "setActive", (active) => {
        if (typeof active === "boolean") service.setActive(active);
    });
    send("sysinfo", "setIface", (iface) => service.setIface(iface));
}

export const registerSysinfo = registerSysinfoBridge;
