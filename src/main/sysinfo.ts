// Main side of the systeminformation worker pool, Electrobun/Bun
// edition. Replaces src/_multithread.ts: Electron utility
// processes become Bun Workers (src/main/siWorker.ts), ipcMain
// handlers become SysinfoService methods the RPC layer calls, and
// webContents.send becomes the injected push callback. Pool,
// cache, poller and payload shapes are unchanged, so the renderer
// siProxy contract (pushes on "edex:sysinfo:update" as
// { [key]: { value, intervalMs } }) holds as-is.
//
// systeminformation is imported lazily, only for the
// main-process fallback (worker-death resilience: panels keep
// updating for 60s instead of freezing while respawn backs
// off). It is external to the main bundle and copied beside it
// (electrobun.config.ts), so neither its parse nor its load
// touches the startup path; the worker bundle carries its own
// bundled copy for the steady-state path.
import * as fs from "node:fs";
import * as os from "node:os";
import { safeParseSysinfoCall } from "../lib/sysinfoSchema.js";
import { createWorkerBackoff } from "../lib/workerBackoff.js";
import { SI_POLL_SCHEDULE, duePollEntries, diffPushValue } from "../lib/siPollSchedule.js";

export type SysinfoPush = (channel: string, payload: unknown) => void;

export type SysinfoLogger = Record<"info" | "warn" | "error", (...args: unknown[]) => void>;

export interface SysinfoServiceOptions {
    // Test seam: replaces worker dispatch entirely (cache, dedupe,
    // views and poller still run). Production leaves it unset.
    execute?: (type: string, args: readonly unknown[]) => Promise<unknown>;
    // Boot's prefixed console logger (ctx.log); signale is gone.
    // Default keeps the same [level] format for tests/direct use.
    log?: SysinfoLogger;
}

const defaultLog: SysinfoLogger = {
    info: (...args) => console.log("[info]", ...args),
    warn: (...args) => console.warn("[warn]", ...args),
    error: (...args) => console.error("[error]", ...args),
};

interface WorkerEntry {
    id: number;
    worker: Worker;
    pending: Set<number>;
    startedAt: number;
    intentionalStop: boolean;
    stopping: boolean;
    exited: boolean;
    firstResponseLogged: boolean;
    lastPendingAt: number;
    busySince: number;
    consecutiveTimeouts: number;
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

type SiModule = Record<string, (...args: unknown[]) => Promise<unknown>>;

export class SysinfoService {
    private readonly push: SysinfoPush;
    private readonly executeOverride: SysinfoServiceOptions["execute"];
    private readonly log: SysinfoLogger;

    // At most two workers, spawned lazily on the first
    // systeminformation call; steady state is one.
    private readonly maxWorkers = Math.max(1, Math.min(2, os.cpus().length - 1));
    private static readonly REQUEST_TIMEOUT_MS = 15000;
    // Short-lived result cache + in-flight dedupe: several panels
    // poll the same data. TTLs stay below the fastest poll that
    // must look live.
    private static readonly CACHE_TTL_MS: Record<string, number> = {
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
    private static readonly CACHE_MAX_ENTRIES = 64;
    // Workers idle-shutdown: polling stops while hidden, so after
    // 10s without a call the pool exits; the next call re-spawns
    // lazily.
    private static readonly WORKER_IDLE_MS = 10000;
    private static readonly PROCESS_VIEWS = new Set(["processesTop", "processesAggTop", "processesCount"]);

    private readonly workers = new Map<number, WorkerEntry>();
    private readonly queue = new Map<number, QueuedRequest>();
    private readonly cache = new Map<string, { expires: number; value: unknown }>();
    private readonly inflight = new Map<string, Promise<unknown>>();
    private requestID = 0;
    private workerSeq = 0;
    private siExecutions = 0;
    private siInvokes = 0;
    private siPushes = 0;
    private lastCallAt = Date.now();
    // Respawn backoff/fallback policy: a worker crashing on
    // startup must not spawn-loop; after repeated rapid exits the
    // pool stops spawning for a cooldown and dispatch runs si in
    // the main process. Intentional (idle) stops are per-worker.
    private readonly backoff = createWorkerBackoff();
    private respawnTimer: NodeJS.Timeout | null = null;
    private retireTimer: NodeJS.Timeout | null = null;
    private statsTimer: NodeJS.Timeout | null = null;
    private siFallback: Promise<SiModule> | null = null;
    private disposed = false;

    // Aggregated poller state (see subscribe()).
    private poller = {
        subscribed: false,
        active: false,
        iface: null as string | null,
        timer: null as NodeJS.Timeout | null,
        lastRunAt: new Map<string, number>(),
        lastPushedValue: new Map<string, unknown>(),
        lastPushedAt: new Map<string, number>(),
        ticking: false,
    };

    constructor(push: SysinfoPush, options: SysinfoServiceOptions = {}) {
        this.push = push;
        this.executeOverride = options.execute;
        this.log = options.log ?? defaultLog;
        if (process.env.EDEX_SI_STATS) {
            let last = 0;
            this.statsTimer = setInterval(() => {
                this.log.info(
                    `systeminformation executions: ${this.siExecutions - last} in last 10s (${this.siExecutions} total), ` +
                        `invokes: ${this.siInvokes} total, pushes: ${this.siPushes} total`
                );
                last = this.siExecutions;
            }, 10000);
            this.statsTimer.unref();
        }
        this.retireTimer = setInterval(() => this.retireIdleWorkers(), 5000);
        this.retireTimer.unref();
    }

    // RPC "sysinfo.call": valibot boundary schema; issue messages
    // are the exact strings lib/sysinfoPolicy.js threw
    // (unit-tested parity).
    async call(type: unknown, ...args: unknown[]): Promise<unknown> {
        this.siInvokes++;
        const parsed = safeParseSysinfoCall(type, args);
        if (!parsed.success) {
            this.log.warn(`Illegal request for systeminformation: ${parsed.issues[0].message}`);
            throw new Error(parsed.issues[0].message);
        }
        return this.callSysinfo(parsed.output.type, parsed.output.args);
    }

    // Aggregated polling + diff push: while subscribed and
    // visible, main polls SI_POLL_SCHEDULE and pushes changed
    // values in one message per tick; the renderer proxy answers
    // panel polls from those values instead of invoking per poll.
    // Hidden stops the poller, which also lets the worker pool
    // idle-stop. call() stays for on-demand calls (fsSize,
    // blockDevices, process modal) and as fallback whenever a
    // pushed value is missing or stale.
    subscribe(): void {
        this.poller.subscribed = true;
        // Fresh values immediately, not at the next panel poll.
        this.poller.lastRunAt.clear();
        this.poller.lastPushedValue.clear();
        this.setPollerActive(this.poller.active);
        void this.pollTick();
    }

    setActive(active: boolean): void {
        if (typeof active !== "boolean") return;
        const wasActive = this.poller.active;
        this.setPollerActive(active);
        if (active && !wasActive) {
            // Returning from hidden: refresh everything now so
            // panels do not show pre-hide values for an interval.
            this.poller.lastRunAt.clear();
            void this.pollTick();
        }
    }

    setIface(iface: unknown): void {
        const parsed = safeParseSysinfoCall("networkStats", [iface]);
        if (!parsed.success) {
            this.log.warn(`Illegal sysinfo iface: ${parsed.issues[0].message}`);
            return;
        }
        const normalized = parsed.output.args[0];
        if (normalized && normalized !== this.poller.iface) {
            this.poller.iface = normalized;
            this.poller.lastRunAt.delete("networkStats");
            void this.pollTick();
        }
    }

    dispose(): void {
        this.disposed = true;
        this.setPollerActive(false);
        this.poller.subscribed = false;
        if (this.retireTimer) clearInterval(this.retireTimer);
        if (this.statsTimer) clearInterval(this.statsTimer);
        if (this.respawnTimer) clearTimeout(this.respawnTimer);
        for (const entry of this.workers.values()) {
            entry.intentionalStop = true;
            entry.stopping = true;
            entry.worker.terminate();
        }
        for (const [id, pending] of this.queue) {
            clearTimeout(pending.timer);
            pending.reject(new Error("systeminformation service disposed"));
            this.queue.delete(id);
        }
    }

    private spawnWorker(): WorkerEntry {
        // Packaged: pre-bundled siWorker.js beside the main bundle
        // (tools/build-worker.ts). Source checkout: the .ts next
        // to this file, which Bun Workers load directly.
        const bundled = new URL("./siWorker.js", import.meta.url);
        const workerUrl = fs.existsSync(bundled) ? bundled : new URL("./siWorker.ts", import.meta.url);
        const worker = new Worker(workerUrl);
        const entry: WorkerEntry = {
            id: ++this.workerSeq,
            worker,
            pending: new Set(),
            startedAt: Date.now(),
            intentionalStop: false,
            stopping: false,
            exited: false,
            firstResponseLogged: false,
            lastPendingAt: Date.now(),
            busySince: 0,
            consecutiveTimeouts: 0,
        };
        this.backoff.noteFork(Date.now());
        this.workers.set(entry.id, entry);
        worker.onmessage = (event: MessageEvent<unknown>) => this.onWorkerMessage(entry, event.data);
        // Bun Workers have no exit event; an uncaught error is the
        // crash signal. Terminate so a half-dead worker cannot
        // answer later, then run the exit policy once.
        worker.onerror = (event) => {
            this.log.error(`systeminformation worker error: ${event.message || "unknown"}`);
            worker.terminate();
            this.onWorkerExit(entry);
        };
        return entry;
    }

    private onWorkerMessage(entry: WorkerEntry, raw: unknown): void {
        if (!raw || typeof raw !== "object") return;
        const parsed = raw as { id: number; ok?: boolean; error?: unknown; result?: unknown };
        // Respawn cost evidence: spawn -> first answered call, the
        // latency a panel sees after the pool idle-stopped.
        if (!entry.firstResponseLogged) {
            entry.firstResponseLogged = true;
            if (process.env.EDEX_SI_STATS) {
                this.log.info(`systeminformation worker first response ${Date.now() - entry.startedAt}ms after spawn`);
            }
        }
        const pending = this.queue.get(parsed.id);
        if (!pending) return;
        this.queue.delete(parsed.id);
        clearTimeout(pending.timer);
        const owner = this.workers.get(pending.workerId);
        if (owner) {
            owner.pending.delete(parsed.id);
            owner.lastPendingAt = Date.now();
            owner.consecutiveTimeouts = 0;
        }
        if (parsed.ok) pending.resolve(parsed.result);
        else pending.reject(new Error(String(parsed.error ?? "systeminformation worker error")));
    }

    private onWorkerExit(entry: WorkerEntry): void {
        if (entry.exited) return;
        entry.exited = true;
        this.workers.delete(entry.id);
        for (const id of entry.pending) {
            const pending = this.queue.get(id);
            if (pending) {
                this.queue.delete(id);
                clearTimeout(pending.timer);
                pending.reject(new Error("systeminformation worker exited"));
            }
        }
        if (this.disposed) return;
        // Respawn per backoff policy. Idle-stop sets
        // intentionalStop before terminating, so it never counts
        // as a crash and never triggers a respawn.
        const verdict = this.backoff.noteExit({
            now: Date.now(),
            uptimeMs: Date.now() - entry.startedAt,
            intentional: entry.intentionalStop,
        });
        if (verdict.action === "fallback") {
            this.log.error(
                `systeminformation worker exited ${verdict.rapidExits} times in a row; ` +
                    "running systeminformation in the main process for 60s instead of respawning."
            );
        } else if (verdict.action === "respawn" && this.liveWorkers().length === 0 && !this.respawnTimer) {
            // Only restore an empty pool; a surviving worker plus
            // dispatch's under-load spawn covers the second slot.
            this.log.warn(`systeminformation worker exited; respawning in ${verdict.delayMs}ms`);
            this.respawnTimer = setTimeout(() => {
                this.respawnTimer = null;
                if (!this.disposed && this.liveWorkers().length === 0 && this.backoff.canFork(Date.now())) {
                    this.spawnWorker();
                }
            }, verdict.delayMs);
            this.respawnTimer.unref();
        }
    }

    private liveWorkers(): WorkerEntry[] {
        return [...this.workers.values()].filter((entry) => !entry.stopping);
    }

    private ensureWorkers(): void {
        // Spawn one worker up front; the second only when the
        // first is busy (dispatch calls ensureWorkers again then).
        // During backoff/fallback no spawn happens: dispatch then
        // runs si directly in the main process for that call.
        if (this.liveWorkers().length === 0 && this.backoff.canFork(Date.now())) this.spawnWorker();
    }

    private retireIdleWorkers(): void {
        // Per-worker retirement: a second worker spawned for a
        // burst must not linger for the whole session just because
        // the pool as a whole never goes idle while visible.
        // Retire surplus workers with no pending work for
        // WORKER_IDLE_MS; intentional stop, so no crash backoff.
        const surplus = this.liveWorkers()
            .filter(
                (entry) => entry.pending.size === 0 && Date.now() - entry.lastPendingAt > SysinfoService.WORKER_IDLE_MS
            )
            .sort((a, b) => a.lastPendingAt - b.lastPendingAt);
        while (this.liveWorkers().length > 1 && surplus.length) {
            const entry = surplus.shift() as WorkerEntry;
            this.stopWorker(entry);
            this.log.info("systeminformation surplus worker retired (steady state is one worker)");
        }
        const live = this.liveWorkers();
        if (live.length && Date.now() - this.lastCallAt > SysinfoService.WORKER_IDLE_MS && this.queue.size === 0) {
            for (const entry of live) this.stopWorker(entry);
            this.log.info("systeminformation workers idle-stopped (will re-spawn on demand)");
        }
    }

    private stopWorker(entry: WorkerEntry): void {
        entry.intentionalStop = true;
        entry.stopping = true;
        entry.worker.terminate();
        // Bun Workers emit no exit event on terminate(), so run
        // the exit bookkeeping here; intentionalStop keeps it
        // from counting as a crash.
        this.onWorkerExit(entry);
    }

    private leastBusyWorker(): WorkerEntry | null {
        let best: WorkerEntry | null = null;
        for (const entry of this.liveWorkers()) {
            if (!best || entry.pending.size < best.pending.size) best = entry;
        }
        return best;
    }

    private async dispatch(type: string, args: readonly unknown[]): Promise<unknown> {
        if (this.executeOverride) return this.executeOverride(type, args);
        this.ensureWorkers();
        let entry = this.leastBusyWorker();
        // Second worker only under sustained load: the startup
        // burst queues >=8 briefly. Queue absorbs bursts; spawn
        // only if still saturated after 2s.
        if (entry && entry.pending.size >= 8) {
            if (!entry.busySince) entry.busySince = Date.now();
            if (
                Date.now() - entry.busySince > 2000 &&
                this.liveWorkers().length < this.maxWorkers &&
                this.backoff.canFork(Date.now())
            ) {
                this.spawnWorker();
                entry = this.leastBusyWorker();
            }
        } else if (entry) {
            entry.busySince = 0;
        }
        if (!entry) {
            // Backoff/fallback: run si in the main process. Loaded
            // lazily so the tree stays out of the startup path.
            this.siFallback ??= import("systeminformation") as Promise<unknown> as Promise<SiModule>;
            const si = await this.siFallback;
            const method = si[type] as (...args: unknown[]) => Promise<unknown>;
            return method(...args);
        }
        const dispatchEntry = entry;
        const id = ++this.requestID;
        this.siExecutions++;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.queue.delete(id);
                dispatchEntry.pending.delete(id);
                reject(new Error(`systeminformation.${type} timed out after ${SysinfoService.REQUEST_TIMEOUT_MS}ms`));
                // Watchdog: a worker whose si call hangs (stuck
                // ps/lsof child) would otherwise wedge the pool —
                // every later request queues onto it and times out
                // forever. Two consecutive timeouts = terminate and
                // let the exit policy respawn/fall back. A single
                // slow call only rejects its caller.
                dispatchEntry.consecutiveTimeouts++;
                if (dispatchEntry.consecutiveTimeouts >= 2 && !dispatchEntry.exited) {
                    this.log.error("systeminformation worker timed out twice in a row; terminating it for respawn.");
                    dispatchEntry.worker.terminate();
                    this.onWorkerExit(dispatchEntry);
                }
            }, SysinfoService.REQUEST_TIMEOUT_MS);
            timer.unref();
            this.queue.set(id, { resolve, reject, timer, workerId: dispatchEntry.id });
            dispatchEntry.pending.add(id);
            dispatchEntry.lastPendingAt = Date.now();
            dispatchEntry.worker.postMessage({ id, type, args: [...args] });
        });
    }

    // Trimmed processes() views: full list stays in main cache;
    // renderer gets top rows / count only (payload was the
    // largest recurring IPC transfer). processesAggTop is the
    // toplist's excludeThreads view (same-name cpu/mem merged)
    // computed here instead of shipping the full list to the
    // renderer every 2s for it to merge.
    private transformResult(type: string, value: unknown): unknown {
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

    // One cached/deduped sysinfo call, shared by call() and the
    // aggregated poller.
    private callSysinfo(type: string, normalizedArgs: readonly unknown[]): Promise<unknown> {
        this.lastCallAt = Date.now();
        const siType = SysinfoService.PROCESS_VIEWS.has(type) ? "processes" : type;
        const key = `${siType}:${JSON.stringify(normalizedArgs)}`;
        const ttl = SysinfoService.CACHE_TTL_MS[type];
        if (ttl !== undefined) {
            const hit = this.cache.get(key);
            if (hit && hit.expires > Date.now()) return Promise.resolve(this.transformResult(type, hit.value));
        }
        const existing = this.inflight.get(key);
        if (existing) return existing.then((v) => this.transformResult(type, v));
        const promise = this.dispatch(siType, normalizedArgs)
            .then((value) => {
                if (ttl !== undefined) {
                    if (this.cache.size >= SysinfoService.CACHE_MAX_ENTRIES) {
                        this.cache.delete(this.cache.keys().next().value as string);
                    }
                    // Shared entries (processes views) expire at
                    // the shortest TTL among their views: storing
                    // with the longest let processesCount's 4.9s
                    // TTL serve stale data to processesTop (1.9s).
                    this.cache.set(key, {
                        expires: Date.now() + Math.min(ttl, SysinfoService.CACHE_TTL_MS[siType] ?? ttl),
                        value,
                    });
                }
                return value;
            })
            .finally(() => this.inflight.delete(key));
        this.inflight.set(key, promise);
        return promise.then((v) => this.transformResult(type, v));
    }

    private async pollTick(): Promise<void> {
        const poller = this.poller;
        if (!poller.subscribed || !poller.active || poller.ticking) return;
        const due = duePollEntries(SI_POLL_SCHEDULE, poller.lastRunAt, Date.now(), Boolean(poller.iface));
        if (!due.length) return;
        poller.ticking = true;
        try {
            const updates: Record<string, { value: unknown; intervalMs: number }> = {};
            // Cap concurrency: the first tick has every entry due,
            // and 11 concurrent systeminformation execs in one
            // worker starve each other past the request timeout
            // on a loaded machine (panels then pin fallback
            // shapes). Three at a time drains the burst in ~1s.
            const runEntry = async (entry: (typeof due)[number]): Promise<void> => {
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
                            this.callSysinfo("processesTop", []),
                            this.callSysinfo("processesAggTop", []),
                            this.callSysinfo("processesCount", []),
                        ]);
                        updates.processesTop = { value: top, intervalMs: entry.intervalMs };
                        updates.processesAggTop = { value: aggTop, intervalMs: entry.intervalMs };
                        updates.processesCount = { value: count, intervalMs: entry.intervalMs };
                    } else if (entry.type === "networkStats") {
                        const value = await this.callSysinfo("networkStats", [poller.iface]);
                        updates[`networkStats:${poller.iface}`] = { value, intervalMs: entry.intervalMs };
                    } else {
                        const value = await this.callSysinfo(entry.type, []);
                        updates[entry.type] = { value, intervalMs: entry.intervalMs };
                    }
                } catch (err) {
                    // A failed poll keeps the previous pushed
                    // value; never kill the tick. Backdate
                    // lastRunAt so the entry retries within ~5s
                    // instead of consuming its whole interval
                    // (a failed 1h cpu poll otherwise stays
                    // silent on the push channel for an hour).
                    poller.lastRunAt.set(entry.type, now - entry.intervalMs + Math.min(5000, entry.intervalMs));
                    this.log.warn(
                        `sysinfo poll ${entry.type} failed: ${err instanceof Error ? err.message : String(err)}`
                    );
                }
            };
            const queue = [...due];
            await Promise.all(
                Array.from({ length: Math.min(3, queue.length) }, async () => {
                    for (let entry = queue.shift(); entry; entry = queue.shift()) await runEntry(entry);
                })
            );
            const changed: Record<string, { value: unknown; intervalMs: number }> = {};
            for (const [key, update] of Object.entries(updates)) {
                const diff = diffPushValue(poller.lastPushedValue.get(key), update.value);
                // Heartbeat: unchanged values re-push at most every
                // 30s so the renderer's staleness expiry (which
                // falls back to call() if the poller dies) does not
                // fire for legitimately static data.
                const heartbeat = Date.now() - (poller.lastPushedAt.get(key) || 0) >= 30000;
                if (diff.changed || heartbeat) {
                    poller.lastPushedValue.set(key, diff.value);
                    poller.lastPushedAt.set(key, Date.now());
                    changed[key] = update;
                }
            }
            if (Object.keys(changed).length) {
                this.siPushes++;
                this.push("edex:sysinfo:update", changed);
            }
        } finally {
            poller.ticking = false;
        }
    }

    private setPollerActive(active: boolean): void {
        this.poller.active = active;
        if (active && this.poller.subscribed && !this.poller.timer) {
            this.poller.timer = setInterval(() => void this.pollTick(), 250);
            this.poller.timer.unref();
            void this.pollTick();
        } else if (!active && this.poller.timer) {
            clearInterval(this.poller.timer);
            this.poller.timer = null;
        }
    }
}
