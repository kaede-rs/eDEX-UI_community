// systeminformation allowlist: only methods the UI calls, with
// argument schemas. Keep in sync with window.si.* call sites.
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
    // Internal trimmed views of processes() (main-side transform,
    // never dispatched to systeminformation under these names):
    // toplist needs only the top rows, cpuinfo only the count.
    "processesTop",
    "processesAggTop",
    "processesCount",
    "system",
]);

// networkStats(iface) is the one call with an argument: an interface
// name from networkInterfaces(), or nothing for all interfaces.
const IFACE_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;

/** @param {unknown} type @param {unknown} args @returns {any[]} */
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
