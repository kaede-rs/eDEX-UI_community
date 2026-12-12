"use strict";

// Main-side aggregated sysinfo polling schedule (Phase 12b). Panels
// used to invoke IPC per poll (~6 invokes/s steady, ~4.5 si
// executions/s); now main polls on this schedule while the window
// is visible and pushes only changed values in one message per
// tick. The renderer proxy answers panel polls from the pushed
// values and falls back to invoke for anything not pushed (fsSize,
// blockDevices, the process-list modal) or not yet fresh.
//
// Intervals match the panels' display cadence after the Phase 12b
// lengthening (battery 15s, cpu speed 2s, RAM 2s); chart-fed data
// (currentLoad, networkStats) stays 1s. "processesViews" is one
// processes() execution fanned out to processesTop /
// processesAggTop / processesCount in _multithread.js.
// networkStats needs the interface name, supplied by the renderer
// (edex:sysinfo:setIface); it is skipped until known.
const SI_POLL_SCHEDULE = [
    { type: "currentLoad", intervalMs: 1000 },
    { type: "networkStats", intervalMs: 1000, needsIface: true },
    { type: "cpuCurrentSpeed", intervalMs: 2000 },
    // Temperature label; sensors read is the priciest recurring
    // exec (~14ms measured) and the value moves slowly.
    { type: "cpuTemperature", intervalMs: 5000 },
    { type: "mem", intervalMs: 2000 },
    { type: "processesViews", intervalMs: 2000 },
    { type: "networkInterfaces", intervalMs: 2000 },
    { type: "networkConnections", intervalMs: 3000 },
    { type: "battery", intervalMs: 15000 },
    { type: "system", intervalMs: 60000 },
    { type: "chassis", intervalMs: 60000 },
    // Static identity (model/cores); live speed is cpuCurrentSpeed.
    // Bounded at 1h, not Infinity, so a VM resize / CPU hotplug is
    // eventually reflected without a restart.
    { type: "cpu", intervalMs: 3600000 },
];

/**
 * Schedule entries due at `now` given last-run timestamps.
 * @param {Array<{type: string, intervalMs: number, needsIface?: boolean}>} schedule
 * @param {Map<string, number>} lastRunAt type -> ms epoch of last run
 * @param {number} now ms epoch
 * @param {boolean} hasIface whether a networkStats iface is known
 */
function duePollEntries(schedule, lastRunAt, now, hasIface) {
    return schedule.filter((entry) => {
        if (entry.needsIface && !hasIface) return false;
        const last = lastRunAt.get(entry.type);
        return last === undefined || now - last >= entry.intervalMs;
    });
}

/**
 * Diff gate for pushes: true when `value` differs from the JSON of
 * the last pushed value. Static/slow data (cpu, system, battery,
 * interfaces) then costs no IPC at all in steady state.
 * @param {string | undefined} previousJson
 * @param {unknown} value
 * @returns {{ changed: boolean, json: string }}
 */
function diffPushValue(previousJson, value) {
    const json = JSON.stringify(value);
    return { changed: json !== previousJson, json };
}

module.exports = { SI_POLL_SCHEDULE, duePollEntries, diffPushValue };
