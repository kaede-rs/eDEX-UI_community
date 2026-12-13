// Main side of the systeminformation worker pool. Workers are
// Electron utility processes (src/_siWorker.js): cluster.fork()
// needs ELECTRON_RUN_AS_NODE, which the packaged RunAsNode fuse
// disables.
//
// startMultithreadController() is called synchronously from
// _boot right after window creation, so the sysinfo handlers are
// registered before the page can subscribe — the same timing the
// old synchronous require("./_multithread.js") had. A dynamic
// import() here would race the renderer's subscribe. The
// systeminformation tree itself stays out of the pre-window path:
// it is required lazily inside the controller (after the window
// exists), exactly when the old require loaded it.
import { ipcMain as ipc, utilityProcess } from "electron";
import type { UtilityProcess } from "electron";
import signale from "signale";
import * as os from "node:os";
import * as path from "node:path";
import { createRequire } from "node:module";
import { handle, on, getAppWindow } from "./lib/ipcGuard.js";
import { safeParseSysinfoCall } from "./lib/sysinfoSchema.js";
import { createWorkerBackoff } from "./lib/workerBackoff.js";
import { SI_POLL_SCHEDULE, duePollEntries, diffPushValue } from "./lib/siPollSchedule.js";

interface WorkerEntry {
    worker: UtilityProcess & { id: number };
    pending: Set<number>;
    startedAt: number;
    intentionalStop: boolean;
    stopping: boolean;
    firstResponseLogged: boolean;
    lastPendingAt: number;
    busySince: number;
}

interface QueuedRequest {
    resolve: (value: unknown) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
    workerId: number;
}

interface ProcessRow {
    pid: number;
    name: string;
    cpu: number;
    mem: number;
}

export function startMultithreadController(): void {
    // Lazy, synchronous, after window creation (see header): the
    // ~720KB systeminformation tree must not load pre-window, and
    // the main-process fallback in dispatch() calls it directly.
    const si = createRequire(import.meta.url)("systeminformation") as typeof import("systeminformation");
    // osx-temperature-sensor (src/package.json optionalDependencies)
    // is systeminformation's own optional native module: it loads it
    // lazily for cpuTemperature() on macOS only. Optional so Linux/
    // Windows installs never build it; without it macOS temperature
    // readings are empty, nothing else changes.

    // At most two workers, forked lazily on the first
    // systeminformation call. The old code forked up to seven workers
    // before the window existed; each is a full Node process.
    const MAX_WORKERS = Math.max(1, Math.min(2, os.cpus().length - 1));
    const REQUEST_TIMEOUT_MS = 15000;
    // Short-lived result cache + in-flight dedupe: several panels poll
    // the same data (toplist 2s + cpuinfo tasks 5s both want
    // processes(); battery/hardware/network-interface data changes
    // slowly). TTLs stay below the fastest poll that must look live.
    const CACHE_TTL_MS: Record<string, number> = {
        processes: 1900,
        processesTop: 1900,
        processesAggTop: 1900,
        processesCount: 4900,
        battery: 9000,
        // Static identity (model/cores), bounded at 1h rather than
        // Infinity so VM resize / CPU hotplug is eventually seen;
        // live speed uses cpuCurrentSpeed. No TTL exceeds this.
        cpu: 3600000,
        system: 60000,
        chassis: 60000,
        blockDevices: 30000,
        networkInterfaces: 30000,
        fsSize: 10000,
        currentLoad: 400,
        cpuCurrentSpeed: 900,
        cpuTemperature: 4900,
        networkStats: 900,
        networkConnections: 4900,
        mem: 1400,
    };
    // Cache is bounded: keys are method+args, args are allowlisted
    // (only networkStats takes one), so this is a belt-and-braces cap.
    const CACHE_MAX_ENTRIES = 64;
    // Workers idle-shutdown: polling stops while hidden, so after
    // 10s without a call the pool exits and frees ~120MB RSS;
    // the next call re-forks lazily (first response after fork is
    // logged under EDEX_SI_STATS; measured well under a second,
    // so 30s of idle RSS was not buying anything). worker_threads
    // would be lighter still but cannot load from the packaged
    // ASAR without unpacking the worker + systeminformation tree,
    // so utilityProcess stays.
    const WORKER_IDLE_MS = 10000;

    const workers = new Map<number, WorkerEntry>(); // id -> entry
    const queue = new Map<number, QueuedRequest>(); // requestId -> request
    const cache = new Map<string, { expires: number; value: unknown }>(); // key -> cached result
    const inflight = new Map<string, Promise<unknown>>(); // key -> Promise
    let requestID = 0;
    let siExecutions = 0;
    let siInvokes = 0;
    let siPushes = 0;
    let lastCallAt = Date.now();
    // Respawn backoff/fallback policy : a worker crashing
    // on startup must not fork-loop; after repeated rapid exits the
    // pool stops forking for a cooldown and dispatch runs si in the
    // main process. Intentional (idle) stops are per-worker flags.
    const backoff = createWorkerBackoff();
    let respawnTimer: NodeJS.Timeout | null = null;

    if (process.env.EDEX_SI_STATS) {
        let last = 0;
        setInterval(() => {
            signale.info(
                `systeminformation executions: ${siExecutions - last} in last 10s (${siExecutions} total), ` +
                    `invokes: ${siInvokes} total, pushes: ${siPushes} total`
            );
            last = siExecutions;
        }, 10000).unref();
    }

    let workerSeq = 0;
    function forkWorker(): WorkerEntry["worker"] {
        const worker = utilityProcess.fork(path.join(import.meta.dirname, "_siWorker.js"), [], {
            serviceName: "edex-sysinfo",
        }) as WorkerEntry["worker"];
        worker.id = ++workerSeq;
        backoff.noteFork(Date.now());
        workers.set(worker.id, {
            worker,
            pending: new Set(),
            startedAt: Date.now(),
            intentionalStop: false,
            stopping: false,
            firstResponseLogged: false,
            lastPendingAt: Date.now(),
            busySince: 0,
        });
        worker.on("message", (raw: unknown) => {
            if (!raw || typeof raw !== "object") return;
            const parsed = raw as { id: number; error?: unknown; res?: unknown };
            // Respawn cost evidence : fork -> first
            // answered call, the latency a panel sees after the
            // pool idle-stopped while hidden.
            const self = workers.get(worker.id);
            if (self && !self.firstResponseLogged) {
                self.firstResponseLogged = true;
                if (process.env.EDEX_SI_STATS) {
                    signale.info(`systeminformation worker first response ${Date.now() - self.startedAt}ms after fork`);
                }
            }
            const pending = queue.get(parsed.id);
            if (!pending) return;
            queue.delete(parsed.id);
            clearTimeout(pending.timer);
            const entry = workers.get(pending.workerId);
            if (entry) {
                entry.pending.delete(parsed.id);
                entry.lastPendingAt = Date.now();
            }
            if (parsed.error) pending.reject(new Error(parsed.error as string));
            else pending.resolve(parsed.res);
        });
        worker.on("exit", (code) => {
            const entry = workers.get(worker.id);
            workers.delete(worker.id);
            if (entry) {
                for (const id of entry.pending) {
                    const pending = queue.get(id);
                    if (pending) {
                        queue.delete(id);
                        clearTimeout(pending.timer);
                        pending.reject(new Error(`systeminformation worker exited (${code})`));
                    }
                }
            }
            // Respawn per backoff policy . Idle-stop sets
            // intentionalStop on the entry before killing, so it never
            // counts as a crash and never triggers a respawn — even if
            // a new call lands between kill() and this exit event.
            const verdict = backoff.noteExit({
                now: Date.now(),
                uptimeMs: entry ? Date.now() - entry.startedAt : 0,
                intentional: Boolean(entry && entry.intentionalStop),
            });
            if (verdict.action === "fallback") {
                signale.error(
                    `systeminformation worker exited (${code}) ${verdict.rapidExits} times in a row; ` +
                        "running systeminformation in the main process for 60s instead of respawning."
                );
            } else if (verdict.action === "respawn" && liveWorkers().length === 0 && !respawnTimer) {
                // Only restore an empty pool; a surviving worker plus
                // dispatch's under-load fork covers the second slot.
                signale.warn(`systeminformation worker exited (${code}); respawning in ${verdict.delayMs}ms`);
                respawnTimer = setTimeout(() => {
                    respawnTimer = null;
                    if (liveWorkers().length === 0 && backoff.canFork(Date.now())) forkWorker();
                }, verdict.delayMs);
                respawnTimer.unref();
            }
        });
        return worker;
    }

    function liveWorkers(): WorkerEntry[] {
        return [...workers.values()].filter((entry) => !entry.stopping);
    }
    function ensureWorkers(): void {
        // Fork one worker up front; the second only when the first
        // is busy (dispatch calls ensureWorkers again then). Steady
        // state is one ~115MB worker, not two. During backoff/
        // fallback no fork happens: dispatch then runs si directly
        // in the main process for that call.
        if (liveWorkers().length === 0 && backoff.canFork(Date.now())) forkWorker();
    }
    setInterval(() => {
        // Per-worker retirement: a second worker forked for a
        // burst must not linger for the whole session just
        // because the pool as a whole never goes idle while
        // visible (measured: steady state was 2 workers /
        // ~240MB, not the intended 1). Retire surplus workers
        // with no pending work for WORKER_IDLE_MS; intentional
        // stop, so no crash backoff.
        const surplus = liveWorkers()
            .filter((entry) => entry.pending.size === 0 && Date.now() - entry.lastPendingAt > WORKER_IDLE_MS)
            .sort((a, b) => a.lastPendingAt - b.lastPendingAt);
        while (liveWorkers().length > 1 && surplus.length) {
            const entry = surplus.shift() as WorkerEntry;
            entry.intentionalStop = true;
            entry.stopping = true;
            entry.worker.kill();
            signale.info("systeminformation surplus worker retired (steady state is one worker)");
        }
        const live = liveWorkers();
        if (live.length && Date.now() - lastCallAt > WORKER_IDLE_MS && queue.size === 0) {
            for (const entry of live) {
                entry.intentionalStop = true;
                entry.stopping = true;
                entry.worker.kill();
            }
            // Entries stay in the map until their exit event reads
            // intentionalStop (earlier bugfix): clearing the map
            // here made every idle-stop look like a crash, so the
            // backoff respawned the pool and this interval killed
            // it again — a fork/kill loop for as long as the window
            // stayed hidden, ending in the 60s main-process
            // fallback. Dispatch skips stopping entries meanwhile.
            signale.info("systeminformation workers idle-stopped (will re-fork on demand)");
        }
    }, 5000).unref();

    function leastBusyWorker(): WorkerEntry | null {
        let best: WorkerEntry | null = null;
        for (const entry of liveWorkers()) {
            if (!best || entry.pending.size < best.pending.size) best = entry;
        }
        return best;
    }

    function dispatch(type: string, arg: unknown): Promise<unknown> {
        ensureWorkers();
        let entry = leastBusyWorker();
        // Second worker only under sustained load: the startup
        // burst queues >=8 briefly and used to fork a worker
        // that then stayed for the session. Queue absorbs
        // bursts; fork only if still saturated after 2s.
        if (entry && entry.pending.size >= 8) {
            if (!entry.busySince) entry.busySince = Date.now();
            if (
                Date.now() - entry.busySince > 2000 &&
                liveWorkers().length < MAX_WORKERS &&
                backoff.canFork(Date.now())
            ) {
                forkWorker();
                entry = leastBusyWorker();
            }
        } else if (entry) {
            entry.busySince = 0;
        }
        if (!entry) {
            const method = (si as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[type] as (
                ...args: unknown[]
            ) => Promise<unknown>;
            return method(...(arg === undefined ? [] : [arg]));
        }
        const dispatchEntry = entry;
        const id = ++requestID;
        siExecutions++;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                queue.delete(id);
                dispatchEntry.pending.delete(id);
                reject(new Error(`systeminformation.${type} timed out after ${REQUEST_TIMEOUT_MS}ms`));
            }, REQUEST_TIMEOUT_MS);
            timer.unref();
            queue.set(id, { resolve, reject, timer, workerId: dispatchEntry.worker.id });
            dispatchEntry.pending.add(id);
            dispatchEntry.lastPendingAt = Date.now();
            dispatchEntry.worker.postMessage({ id, type, arg });
        });
    }

    // Trimmed processes() views: full list stays in main cache;
    // renderer gets top rows / count only (payload was the largest
    // recurring IPC transfer). processesAggTop is the toplist's
    // excludeThreads view (same-name cpu/mem merged, the default
    // setting) computed here instead of shipping the full list to
    // the renderer every 2s for it to merge .
    function transformResult(type: string, value: unknown): unknown {
        if (type === "processesCount") return { all: (value as { all: unknown }).all };
        if (type === "processesTop" || type === "processesAggTop") {
            let list = [...(value as { list: ProcessRow[] }).list];
            if (type === "processesAggTop") {
                list.sort((a, b) => a.pid - b.pid);
                const byName = new Map<string, ProcessRow>();
                for (const proc of list) {
                    const first = byName.get(proc.name);
                    if (first) {
                        first.cpu += proc.cpu;
                        first.mem += proc.mem;
                    } else {
                        byName.set(proc.name, { pid: proc.pid, name: proc.name, cpu: proc.cpu, mem: proc.mem });
                    }
                }
                list = [...byName.values()];
            }
            list = list
                .sort((a, b) => (b.cpu - a.cpu) * 100 + b.mem - a.mem)
                .slice(0, 25)
                .map(({ pid, name, cpu, mem }) => ({ pid, name, cpu, mem }));
            return { ...(value as Record<string, unknown>), list };
        }
        return value;
    }

    const PROCESS_VIEWS = new Set(["processesTop", "processesAggTop", "processesCount"]);

    // One cached/deduped sysinfo call, shared by the invoke handler
    // and the aggregated poller below.
    function callSysinfo(type: string, normalizedArgs: readonly unknown[]): Promise<unknown> {
        lastCallAt = Date.now();
        const siType = PROCESS_VIEWS.has(type) ? "processes" : type;
        const key = `${siType}:${JSON.stringify(normalizedArgs)}`;
        const ttl = CACHE_TTL_MS[type];
        if (ttl !== undefined) {
            const hit = cache.get(key);
            if (hit && hit.expires > Date.now()) return Promise.resolve(transformResult(type, hit.value));
        }
        const existing = inflight.get(key);
        if (existing) return existing.then((v) => transformResult(type, v));
        const promise = dispatch(siType, normalizedArgs[0])
            .then((value) => {
                if (ttl !== undefined) {
                    if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
                    cache.set(key, { expires: Date.now() + Math.max(ttl, CACHE_TTL_MS[siType] || 0), value });
                }
                return value;
            })
            .finally(() => inflight.delete(key));
        inflight.set(key, promise);
        return promise.then((v) => transformResult(type, v));
    }

    handle(ipc, "edex:sysinfo:call", async (e, type, ...args) => {
        siInvokes++;
        // valibot boundary schema; issue messages are the exact
        // strings lib/sysinfoPolicy.js threw (unit-tested parity).
        const parsed = safeParseSysinfoCall(type, args);
        if (!parsed.success) {
            signale.warn(`Illegal request for systeminformation: ${parsed.issues[0].message}`);
            throw new Error(parsed.issues[0].message);
        }
        return callSysinfo(parsed.output.type, parsed.output.args);
    });

    // Aggregated polling + diff push : while subscribed
    // and visible, main polls SI_POLL_SCHEDULE and pushes changed
    // values in one message per tick; the renderer proxy answers
    // panel polls from those values instead of invoking per poll
    // (~6 invokes/s -> ping + on-demand only). Hidden stops the
    // poller, which also lets the worker pool idle-stop. The
    // invoke path above stays for on-demand calls (fsSize,
    // blockDevices, process modal) and as fallback whenever a
    // pushed value is missing or stale.
    const poller: {
        subscribed: boolean;
        active: boolean;
        iface: string | null;
        timer: NodeJS.Timeout | null;
        lastRunAt: Map<string, number>;
        lastPushedValue: Map<string, unknown>;
        lastPushedAt: Map<string, number>;
        ticking: boolean;
    } = {
        subscribed: false,
        active: false,
        iface: null,
        timer: null,
        lastRunAt: new Map(),
        lastPushedValue: new Map(),
        lastPushedAt: new Map(),
        ticking: false,
    };
    async function pollTick(): Promise<void> {
        if (!poller.subscribed || !poller.active || poller.ticking) return;
        const due = duePollEntries(SI_POLL_SCHEDULE, poller.lastRunAt, Date.now(), Boolean(poller.iface));
        if (!due.length) return;
        poller.ticking = true;
        try {
            const updates: Record<string, { value: unknown; intervalMs: number }> = {};
            await Promise.all(
                due.map(async (entry) => {
                    // Align to the wall-second grid: every interval
                    // is a whole number of seconds, so due entries
                    // group into one push message per second instead
                    // of scattering across ticks by start offset.
                    const now = Date.now();
                    poller.lastRunAt.set(entry.type, now - (now % 1000));
                    try {
                        if (entry.type === "processesViews") {
                            // One processes() execution, three views.
                            const [top, aggTop, count] = await Promise.all([
                                callSysinfo("processesTop", []),
                                callSysinfo("processesAggTop", []),
                                callSysinfo("processesCount", []),
                            ]);
                            updates.processesTop = { value: top, intervalMs: entry.intervalMs };
                            updates.processesAggTop = { value: aggTop, intervalMs: entry.intervalMs };
                            updates.processesCount = { value: count, intervalMs: entry.intervalMs };
                        } else if (entry.type === "networkStats") {
                            const value = await callSysinfo("networkStats", [poller.iface]);
                            updates[`networkStats:${poller.iface}`] = { value, intervalMs: entry.intervalMs };
                        } else {
                            const value = await callSysinfo(entry.type, []);
                            updates[entry.type] = { value, intervalMs: entry.intervalMs };
                        }
                    } catch (err) {
                        // A failed poll keeps the previous pushed
                        // value; its renderer-side expiry eventually
                        // falls back to invoke. Never kill the tick.
                        signale.warn(
                            `sysinfo poll ${entry.type} failed: ${err instanceof Error ? err.message : String(err)}`
                        );
                    }
                })
            );
            const changed: Record<string, { value: unknown; intervalMs: number }> = {};
            for (const [key, update] of Object.entries(updates)) {
                const diff = diffPushValue(poller.lastPushedValue.get(key), update.value);
                // Heartbeat: unchanged values re-push at most every
                // 30s so the renderer's staleness expiry (which
                // falls back to invoke if the poller dies) does not
                // fire for legitimately static data.
                const heartbeat = Date.now() - (poller.lastPushedAt.get(key) || 0) >= 30000;
                if (diff.changed || heartbeat) {
                    poller.lastPushedValue.set(key, diff.value);
                    poller.lastPushedAt.set(key, Date.now());
                    changed[key] = update;
                }
            }
            const win = getAppWindow();
            if (win && Object.keys(changed).length) {
                siPushes++;
                win.webContents.send("edex:sysinfo:update", changed);
            }
        } finally {
            poller.ticking = false;
        }
    }
    function setPollerActive(active: boolean): void {
        poller.active = active;
        if (active && poller.subscribed && !poller.timer) {
            poller.timer = setInterval(() => void pollTick(), 250);
            poller.timer.unref();
            void pollTick();
        } else if (!active && poller.timer) {
            clearInterval(poller.timer);
            poller.timer = null;
        }
    }
    on(ipc, "edex:sysinfo:subscribe", () => {
        poller.subscribed = true;
        // Fresh values immediately, not at the next panel poll.
        poller.lastRunAt.clear();
        poller.lastPushedValue.clear();
        setPollerActive(poller.active);
        void pollTick();
    });
    on(ipc, "edex:sysinfo:setActive", (e, active) => {
        if (typeof active !== "boolean") return;
        const wasActive = poller.active;
        setPollerActive(active);
        if (active && !wasActive) {
            // Returning from hidden: refresh everything now so
            // panels do not show pre-hide values for an interval.
            poller.lastRunAt.clear();
            void pollTick();
        }
    });
    on(ipc, "edex:sysinfo:setIface", (e, iface) => {
        const parsed = safeParseSysinfoCall("networkStats", [iface]);
        if (!parsed.success) {
            signale.warn(`Illegal sysinfo iface: ${parsed.issues[0].message}`);
            return;
        }
        const normalized = parsed.output.args[0];
        if (normalized && normalized !== poller.iface) {
            poller.iface = normalized;
            poller.lastRunAt.delete("networkStats");
            void pollTick();
        }
    });

    signale.success("Multithreaded controller ready (workers fork lazily, max " + MAX_WORKERS + ")");
}
