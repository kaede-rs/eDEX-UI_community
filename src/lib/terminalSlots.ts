// Extra-terminal slot allocation (Phase 12a). extraTtys maps port ->
// null (free) | {} (reserved, spawn in flight) | Terminal (live).
// The old spawn handler reserved with a bare {} and never gave the
// slot back when `new Terminal` threw synchronously, so four failed
// spawns permanently killed tab creation. Reserve/release live here
// so the failure path is unit-testable without Electron/node-pty.

// A live Terminal is told apart from the {} reservation placeholder
// by its close method; that is the only member this policy touches.
export interface TerminalSlotHolder {
    close?: () => void;
}

export type TerminalSlot = TerminalSlotHolder | null;

export type ExtraTerminals = Record<string, TerminalSlot>;

// Reserve the first free slot not in `exclude` (ports already tried
// and found busy in this spawn attempt). Returns the reserved port,
// or null when no slot is free.
export function reserveExtraTerminalSlot(extraTtys: ExtraTerminals, exclude: Set<number> = new Set()): number | null {
    for (const key of Object.keys(extraTtys)) {
        const port = Number(key);
        if (extraTtys[key] === null && !exclude.has(port)) {
            extraTtys[key] = {};
            return port;
        }
    }
    return null;
}

// Give a reserved slot back. Only a placeholder ({}) is released: a
// live Terminal in the slot is never clobbered by a late failure path.
export function releaseExtraTerminalSlot(extraTtys: ExtraTerminals, port: number): boolean {
    const current = extraTtys[port];
    if (current !== null && typeof current === "object" && typeof current.close !== "function") {
        extraTtys[port] = null;
        return true;
    }
    return false;
}
