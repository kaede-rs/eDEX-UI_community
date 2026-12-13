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

export interface WorkerBackoffOptions {
    baseMs?: number;
    maxMs?: number;
    rapidMs?: number;
    maxRapidExits?: number;
    fallbackCooldownMs?: number;
}

export interface WorkerExit {
    now: number;
    uptimeMs: number;
    intentional?: boolean;
}

export interface WorkerBackoffDecision {
    // "respawn" after delayMs, "fallback" (stop forking, run in
    // main), or "none" (intentional stop).
    action: "respawn" | "fallback" | "none";
    delayMs: number;
    rapidExits: number;
}

export interface WorkerBackoff {
    noteExit(exit: WorkerExit): WorkerBackoffDecision;
    // Forking allowed now.
    canFork(now: number): boolean;
    // Run si in main now.
    inFallback(now: number): boolean;
    // A fork is happening after the cooldown/backoff elapsed:
    // clear the counters so the new worker gets a fresh budget.
    noteFork(now: number): void;
}

export function createWorkerBackoff(opts: WorkerBackoffOptions = {}): WorkerBackoff {
    const baseMs = opts.baseMs ?? 250;
    const maxMs = opts.maxMs ?? 5000;
    const rapidMs = opts.rapidMs ?? 5000;
    const maxRapidExits = opts.maxRapidExits ?? 5;
    const fallbackCooldownMs = opts.fallbackCooldownMs ?? 60000;

    let rapidExits = 0;
    let nextForkAt = 0; // earliest time a (re)fork is allowed
    let fallbackUntil = 0; // direct-main execution until this time

    return {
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
        canFork(now) {
            return now >= nextForkAt;
        },
        inFallback(now) {
            return now < fallbackUntil;
        },
        noteFork(now) {
            if (now >= fallbackUntil && fallbackUntil !== 0) {
                rapidExits = 0;
                fallbackUntil = 0;
                nextForkAt = 0;
            }
        },
    };
}
