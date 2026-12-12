"use strict";

// sysinfo worker respawn policy (Phase 12a). The old pool respawned
// immediately on every exit: a worker that crashes on startup (bad
// native dep, broken systeminformation) crash-looped at full speed,
// forking a ~115MB process per iteration. Policy: exponential
// backoff between respawns, and after maxRapidExits consecutive
// rapid exits, stop forking for a cooldown and let dispatch fall
// back to direct systeminformation calls in the main process (the
// path already exists for an empty pool). A worker that survived
// rapidMs before exiting resets the counter — that is a crash, not
// a crash loop. Intentional stops (idle-stop) never count.

/**
 * @param {{ baseMs?: number, maxMs?: number, rapidMs?: number,
 *           maxRapidExits?: number, fallbackCooldownMs?: number }} [opts]
 */
function createWorkerBackoff(opts = {}) {
    const baseMs = opts.baseMs ?? 250;
    const maxMs = opts.maxMs ?? 5000;
    const rapidMs = opts.rapidMs ?? 5000;
    const maxRapidExits = opts.maxRapidExits ?? 5;
    const fallbackCooldownMs = opts.fallbackCooldownMs ?? 60000;

    let rapidExits = 0;
    let nextForkAt = 0; // earliest time a (re)fork is allowed
    let fallbackUntil = 0; // direct-main execution until this time

    return {
        /**
         * Record a worker exit. Returns the action for the pool:
         * "respawn" after delayMs, "fallback" (stop forking, run in
         * main), or "none" (intentional stop).
         * @param {{ now: number, uptimeMs: number, intentional?: boolean }}
         * @returns {{ action: string, delayMs: number, rapidExits: number }}
         */
        noteExit({ now, uptimeMs, intentional = false }) {
            if (intentional) return { action: "none", delayMs: 0, rapidExits };
            if (uptimeMs >= rapidMs) {
                rapidExits = 0;
                nextForkAt = 0;
                return { action: "respawn", delayMs: 0, rapidExits };
            }
            rapidExits++;
            if (rapidExits >= maxRapidExits) {
                fallbackUntil = now + fallbackCooldownMs;
                nextForkAt = fallbackUntil;
                return { action: "fallback", delayMs: fallbackCooldownMs, rapidExits };
            }
            const delayMs = Math.min(maxMs, baseMs * 2 ** (rapidExits - 1));
            nextForkAt = now + delayMs;
            return { action: "respawn", delayMs, rapidExits };
        },
        /** @param {number} now @returns {boolean} forking allowed now */
        canFork(now) {
            return now >= nextForkAt;
        },
        /** @param {number} now @returns {boolean} run si in main now */
        inFallback(now) {
            return now < fallbackUntil;
        },
        /**
         * A fork is happening after the cooldown/backoff elapsed:
         * clear the counters so the new worker gets a fresh budget.
         * @param {number} now
         */
        noteFork(now) {
            if (now >= fallbackUntil && fallbackUntil !== 0) {
                rapidExits = 0;
                fallbackUntil = 0;
                nextForkAt = 0;
            }
        },
    };
}

module.exports = { createWorkerBackoff };
