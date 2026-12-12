// Main side of the systeminformation worker pool. Workers are
// Electron utility processes (src/_siWorker.js): cluster.fork()
// needs ELECTRON_RUN_AS_NODE, which the packaged RunAsNode fuse
// disables (Phase 11a).
{
    const { ipcMain: ipc, utilityProcess } = require("electron");
    const signale = require("signale");
    const os = require("os");
    const path = require("path");
    const si = require("systeminformation");
    const { handle } = require("./lib/ipcGuard.js");
    const { validateSysinfoCall } = require("./lib/sysinfoPolicy.js");
    const { createWorkerBackoff } = require("./lib/workerBackoff.js");
    // osx-temperature-sensor (src/package.json optionalDependencies)
    // is systeminformation's own optional native module: it loads it
    // lazily for cpuTemperature() on macOS only. Optional so Linux/
    // Windows installs never build it; without it macOS temperature
    // readings are empty, nothing else changes.

    // Phase 10b: at most two workers, forked lazily on the first
    // systeminformation call. The old code forked up to seven workers
    // before the window existed; each is a full Node process.
    const MAX_WORKERS = Math.max(1, Math.min(2, os.cpus().length - 1));
    const REQUEST_TIMEOUT_MS = 15000;
    // Short-lived result cache + in-flight dedupe: several panels poll
    // the same data (toplist 2s + cpuinfo tasks 5s both want
    // processes(); battery/hardware/network-interface data changes
    // slowly). TTLs stay below the fastest poll that must look live.
    const CACHE_TTL_MS = {
        processes: 1900,
        processesTop: 1900,
        processesCount: 4900,
        battery: 9000,
        cpu: 3600000, // static info; live speed uses cpuCurrentSpeed
        system: 60000,
        chassis: 60000,
        blockDevices: 30000,
        networkInterfaces: 30000,
        fsSize: 10000,
        currentLoad: 400,
        cpuCurrentSpeed: 900,
        cpuTemperature: 1900,
        networkStats: 900,
        networkConnections: 2900,
        mem: 1400,
    };
    // Cache is bounded: keys are method+args, args are allowlisted
    // (only networkStats takes one), so this is a belt-and-braces cap.
    const CACHE_MAX_ENTRIES = 64;
    // Workers idle-shutdown: polling stops while hidden, so after
    // 30s without a call the pool exits and frees ~230MB RSS;
    // the next call re-forks lazily. worker_threads would be
    // lighter still but cannot load from the packaged ASAR
    // without unpacking the worker + systeminformation tree,
    // so utilityProcess stays.
    const WORKER_IDLE_MS = 30000;

    const workers = new Map(); // id -> { worker, pending:Set<requestId> }
    const queue = new Map(); // requestId -> { resolve, reject, timer, workerId }
    const cache = new Map(); // key -> { expires, value }
    const inflight = new Map(); // key -> Promise
    let requestID = 0;
    let siExecutions = 0;
    let siInvokes = 0;
    let lastCallAt = Date.now();
    // Respawn backoff/fallback policy (Phase 12a): a worker crashing
    // on startup must not fork-loop; after repeated rapid exits the
    // pool stops forking for a cooldown and dispatch runs si in the
    // main process. Intentional (idle) stops are per-worker flags.
    const backoff = createWorkerBackoff();
    let respawnTimer = null;

    if (process.env.EDEX_SI_STATS) {
        let last = 0;
        setInterval(() => {
            signale.info(
                `systeminformation executions: ${siExecutions - last} in last 10s (${siExecutions} total), invokes: ${siInvokes} total`
            );
            last = siExecutions;
        }, 10000).unref();
    }

    let workerSeq = 0;
    function forkWorker() {
        const worker = utilityProcess.fork(path.join(__dirname, "_siWorker.js"), [], {
            serviceName: "edex-sysinfo",
        });
        worker.id = ++workerSeq;
        backoff.noteFork(Date.now());
        workers.set(worker.id, { worker, pending: new Set(), startedAt: Date.now(), intentionalStop: false });
        worker.on("message", (parsed) => {
            if (!parsed || typeof parsed !== "object") return;
            const pending = queue.get(parsed.id);
            if (!pending) return;
            queue.delete(parsed.id);
            clearTimeout(pending.timer);
            const entry = workers.get(pending.workerId);
            if (entry) entry.pending.delete(parsed.id);
            if (parsed.error) pending.reject(new Error(parsed.error));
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
            // Respawn per backoff policy (Phase 12a). Idle-stop sets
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
            } else if (verdict.action === "respawn" && workers.size === 0 && !respawnTimer) {
                // Only restore an empty pool; a surviving worker plus
                // dispatch's under-load fork covers the second slot.
                signale.warn(`systeminformation worker exited (${code}); respawning in ${verdict.delayMs}ms`);
                respawnTimer = setTimeout(() => {
                    respawnTimer = null;
                    if (workers.size === 0 && backoff.canFork(Date.now())) forkWorker();
                }, verdict.delayMs);
                respawnTimer.unref();
            }
        });
        return worker;
    }

    function ensureWorkers() {
        // Fork one worker up front; the second only when the first
        // is busy (dispatch calls ensureWorkers again then). Steady
        // state is one ~115MB worker, not two. During backoff/
        // fallback no fork happens: dispatch then runs si directly
        // in the main process for that call.
        if (workers.size === 0 && backoff.canFork(Date.now())) forkWorker();
    }
    setInterval(() => {
        if (workers.size && Date.now() - lastCallAt > WORKER_IDLE_MS && queue.size === 0) {
            for (const entry of workers.values()) {
                entry.intentionalStop = true;
                entry.worker.kill();
            }
            workers.clear();
            signale.info("systeminformation workers idle-stopped (will re-fork on demand)");
        }
    }, 5000).unref();

    function leastBusyWorker() {
        let best = null;
        for (const entry of workers.values()) {
            if (!best || entry.pending.size < best.pending.size) best = entry;
        }
        return best;
    }

    function dispatch(type, arg) {
        ensureWorkers();
        let entry = leastBusyWorker();
        if (entry && entry.pending.size >= 8 && workers.size < MAX_WORKERS && backoff.canFork(Date.now())) {
            forkWorker();
            entry = leastBusyWorker();
        }
        if (!entry) return si[type](...(arg === undefined ? [] : [arg]));
        const id = ++requestID;
        siExecutions++;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                queue.delete(id);
                entry.pending.delete(id);
                reject(new Error(`systeminformation.${type} timed out after ${REQUEST_TIMEOUT_MS}ms`));
            }, REQUEST_TIMEOUT_MS);
            timer.unref();
            queue.set(id, { resolve, reject, timer, workerId: entry.worker.id });
            entry.pending.add(id);
            entry.worker.postMessage({ id, type, arg });
        });
    }

    // Trimmed processes() views: full list stays in main cache;
    // renderer gets top rows / count only (payload was the largest
    // recurring IPC transfer).
    function transformResult(type, value) {
        if (type === "processesCount") return { all: value.all };
        if (type === "processesTop") {
            const list = [...value.list]
                .sort((a, b) => (b.cpu - a.cpu) * 100 + b.mem - a.mem)
                .slice(0, 25)
                .map(({ pid, name, cpu, mem }) => ({ pid, name, cpu, mem }));
            return { ...value, list };
        }
        return value;
    }

    handle(ipc, "edex:sysinfo:call", async (e, type, ...args) => {
        siInvokes++;
        lastCallAt = Date.now();
        let normalizedArgs;
        try {
            normalizedArgs = validateSysinfoCall(type, args);
        } catch (err) {
            signale.warn(`Illegal request for systeminformation: ${err.message}`);
            throw err;
        }
        const siType = type === "processesTop" || type === "processesCount" ? "processes" : type;
        const key = `${siType}:${JSON.stringify(normalizedArgs)}`;
        const ttl = CACHE_TTL_MS[type];
        if (ttl !== undefined) {
            const hit = cache.get(key);
            if (hit && hit.expires > Date.now()) return transformResult(type, hit.value);
        }
        if (inflight.has(key)) return inflight.get(key).then((v) => transformResult(type, v));
        const promise = dispatch(siType, normalizedArgs[0])
            .then((value) => {
                if (ttl !== undefined) {
                    if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value);
                    cache.set(key, { expires: Date.now() + Math.max(ttl, CACHE_TTL_MS[siType] || 0), value });
                }
                return value;
            })
            .finally(() => inflight.delete(key));
        inflight.set(key, promise);
        return promise.then((v) => transformResult(type, v));
    });

    signale.success("Multithreaded controller ready (workers fork lazily, max " + MAX_WORKERS + ")");
}
