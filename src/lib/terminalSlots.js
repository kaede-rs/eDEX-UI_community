"use strict";

// Extra-terminal slot allocation (Phase 12a). extraTtys maps port ->
// null (free) | {} (reserved, spawn in flight) | Terminal (live).
// The old spawn handler reserved with a bare {} and never gave the
// slot back when `new Terminal` threw synchronously, so four failed
// spawns permanently killed tab creation. Reserve/release live here
// so the failure path is unit-testable without Electron/node-pty.

/**
 * Reserve the first free slot not in `exclude` (ports already tried
 * and found busy in this spawn attempt).
 * @param {Record<string, any>} extraTtys
 * @param {Set<number>} [exclude]
 * @returns {number|null} reserved port, or null when no slot is free
 */
function reserveExtraTerminalSlot(extraTtys, exclude = new Set()) {
    for (const key of Object.keys(extraTtys)) {
        const port = Number(key);
        if (extraTtys[key] === null && !exclude.has(port)) {
            extraTtys[key] = {};
            return port;
        }
    }
    return null;
}

/**
 * Give a reserved slot back. Only a placeholder ({}) is released: a
 * live Terminal in the slot is never clobbered by a late failure path.
 * @param {Record<string, any>} extraTtys
 * @param {number} port
 * @returns {boolean} whether the slot was released
 */
function releaseExtraTerminalSlot(extraTtys, port) {
    const current = extraTtys[port];
    if (current !== null && typeof current === "object" && typeof current.close !== "function") {
        extraTtys[port] = null;
        return true;
    }
    return false;
}

module.exports = { reserveExtraTerminalSlot, releaseExtraTerminalSlot };
