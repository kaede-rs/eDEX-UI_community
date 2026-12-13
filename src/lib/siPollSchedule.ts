// Main-side aggregated sysinfo polling schedule. Panels
// used to invoke IPC per poll (~6 invokes/s steady, ~4.5 si
// executions/s); now main polls on this schedule while the window
// is visible and pushes only changed values in one message per
// tick. The renderer proxy answers panel polls from the pushed
// values and falls back to invoke for anything not pushed (fsSize,
// blockDevices, the process-list modal) or not yet fresh.
//
// Intervals match the panels' display cadence after lengthening (battery 15s, cpu speed 2s, RAM 2s); chart-fed data
// (currentLoad, networkStats) stays 1s. "processesViews" is one
// processes() execution fanned out to processesTop /
// processesAggTop / processesCount in _multithread.js.
// networkStats needs the interface name, supplied by the renderer
// (edex:sysinfo:setIface); it is skipped until known.

export interface SiPollEntry {
    type: string;
    intervalMs: number;
    needsIface?: boolean;
}

export const SI_POLL_SCHEDULE: SiPollEntry[] = [
    { type: "currentLoad", intervalMs: 1000 },
    { type: "networkStats", intervalMs: 1000, needsIface: true },
    { type: "cpuCurrentSpeed", intervalMs: 2000 },
    // Temperature label; sensors read is the priciest recurring
    // exec (~14ms measured) and the value moves slowly.
    { type: "cpuTemperature", intervalMs: 5000 },
    { type: "mem", intervalMs: 2000 },
    { type: "processesViews", intervalMs: 2000 },
    { type: "networkInterfaces", intervalMs: 10000 },
    { type: "networkConnections", intervalMs: 5000 },
    { type: "battery", intervalMs: 15000 },
    { type: "system", intervalMs: 60000 },
    { type: "chassis", intervalMs: 60000 },
    // Static identity (model/cores); live speed is cpuCurrentSpeed.
    // Bounded at 1h, not Infinity, so a VM resize / CPU hotplug is
    // eventually reflected without a restart.
    { type: "cpu", intervalMs: 3600000 },
];

// Schedule entries due at `now` given last-run timestamps
// (lastRunAt: type -> ms epoch of last run; hasIface: whether a
// networkStats iface is known).
export function duePollEntries(
    schedule: readonly SiPollEntry[],
    lastRunAt: Map<string, number>,
    now: number,
    hasIface: boolean
): SiPollEntry[] {
    return schedule.filter((entry) => {
        if (entry.needsIface && !hasIface) return false;
        const last = lastRunAt.get(entry.type);
        return last === undefined || now - last >= entry.intervalMs;
    });
}

// Diff gate for pushes: true when `value` differs structurally
// from the last pushed value. Field comparison instead of
// JSON.stringify: volatile payloads (processes, connections)
// stringified whole every tick only to conclude "changed".
// The previous value is kept by reference; poll results are
// fresh objects each run and never mutated after push
// (transformResult copies rows), so no clone is needed.
export function diffPushValue<T>(previous: unknown, value: T): { changed: boolean; value: T } {
    return { changed: !deepEqual(previous, value), value };
}

function deepEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const recordA = a as Record<string, unknown>;
    const recordB = b as Record<string, unknown>;
    const keysA = Object.keys(recordA);
    if (keysA.length !== Object.keys(recordB).length) return false;
    for (const key of keysA) {
        if (!Object.prototype.hasOwnProperty.call(recordB, key) || !deepEqual(recordA[key], recordB[key])) {
            return false;
        }
    }
    return true;
}
