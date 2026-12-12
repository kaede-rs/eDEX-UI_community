// systeminformation bridge allowlist (Phase 10a).
//
// The renderer used to name any property of the `si` object and main
// called it — including inherited names like "constructor". Only the
// methods the UI actually calls are allowed now, each with an argument
// schema. Keep this list in sync with `window.si.*` call sites.
const NO_ARG_METHODS = new Set([
    "battery",
    "blockDevices",
    "chassis",
    "cpu",
    "cpuCurrentSpeed",
    "cpuTemperature",
    "currentLoad",
    "fsSize",
    "mem",
    "networkConnections",
    "networkInterfaces",
    "processes",
    "system",
]);

// networkStats(iface) is the one call with an argument: an interface
// name from networkInterfaces(), or nothing for all interfaces.
const IFACE_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;

function validateSysinfoCall(type, args) {
    if (typeof type !== "string") throw new Error("sysinfo method must be a string");
    if (!Array.isArray(args)) throw new Error("sysinfo arguments must be an array");
    if (NO_ARG_METHODS.has(type)) {
        if (args.length !== 0) throw new Error(`sysinfo.${type} takes no arguments`);
        return [];
    }
    if (type === "networkStats") {
        if (args.length === 0 || args[0] === undefined || args[0] === null) return [];
        if (args.length !== 1 || typeof args[0] !== "string" || !IFACE_PATTERN.test(args[0])) {
            throw new Error("sysinfo.networkStats argument must be an interface name");
        }
        return [args[0]];
    }
    throw new Error(`sysinfo method not allowed: ${type}`);
}

module.exports = { validateSysinfoCall, NO_ARG_METHODS };
