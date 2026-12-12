const cluster = require("cluster");

if (cluster.isPrimary) {
    const { ipcMain: ipc } = require("electron");
    const signale = require("signale");
    const os = require("os");
    const path = require("path");
    const si = require("systeminformation");
    const { handle } = require("./lib/ipcGuard.js");
    const { validateSysinfoCall } = require("./lib/sysinfoPolicy.js");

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
        processes: 1500,
        battery: 9000,
        cpu: Infinity, // static info; live speed uses cpuCurrentSpeed
        system: 60000,
        chassis: 60000,
        blockDevices: 30000,
        networkInterfaces: 30000,
        fsSize: 10000,
    };

    cluster.setupPrimary({ exec: path.join(__dirname, "_multithread.js") });

    const workers = new Map(); // id -> { worker, pending:Set<requestId> }
    const queue = new Map(); // requestId -> { resolve, reject, timer, workerId }
    const cache = new Map(); // key -> { expires, value }
    const inflight = new Map(); // key -> Promise
    let requestID = 0;
    let siExecutions = 0;

    if (process.env.EDEX_SI_STATS) {
        let last = 0;
        setInterval(() => {
            signale.info(`systeminformation executions: ${siExecutions - last} in last 10s (${siExecutions} total)`);
            last = siExecutions;
        }, 10000).unref();
    }

    function forkWorker() {
        const worker = cluster.fork();
        workers.set(worker.id, { worker, pending: new Set() });
        worker.on("message", (msg) => {
            let parsed;
            try {
                parsed = JSON.parse(msg);
            } catch {
                return;
            }
            const pending = queue.get(parsed.id);
            if (!pending) return;
            queue.delete(parsed.id);
            clearTimeout(pending.timer);
            const entry = workers.get(pending.workerId);
            if (entry) entry.pending.delete(parsed.id);
            if (parsed.error) pending.reject(new Error(parsed.error));
            else pending.resolve(parsed.res);
        });
        worker.on("exit", (code, signal) => {
            const entry = workers.get(worker.id);
            workers.delete(worker.id);
            if (entry) {
                for (const id of entry.pending) {
                    const pending = queue.get(id);
                    if (pending) {
                        queue.delete(id);
                        clearTimeout(pending.timer);
                        pending.reject(new Error(`systeminformation worker exited (${signal || code})`));
                    }
                }
            }
            // Respawn to keep the pool at strength (only once the pool
            // has been started; never during shutdown).
            if (!worker.exitedAfterDisconnect && workers.size < MAX_WORKERS) {
                signale.warn(`systeminformation worker ${worker.process.pid} exited; respawning`);
                forkWorker();
            }
        });
        return worker;
    }

    function ensureWorkers() {
        while (workers.size < MAX_WORKERS) forkWorker();
    }

    function leastBusyWorker() {
        let best = null;
        for (const entry of workers.values()) {
            if (!best || entry.pending.size < best.pending.size) best = entry;
        }
        return best;
    }

    function dispatch(type, arg) {
        ensureWorkers();
        const entry = leastBusyWorker();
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
            entry.worker.send(JSON.stringify({ id, type, arg }));
        });
    }

    handle(ipc, "edex:sysinfo:call", async (e, type, ...args) => {
        let normalizedArgs;
        try {
            normalizedArgs = validateSysinfoCall(type, args);
        } catch (err) {
            signale.warn(`Illegal request for systeminformation: ${err.message}`);
            throw err;
        }
        const key = `${type}:${JSON.stringify(normalizedArgs)}`;
        const ttl = CACHE_TTL_MS[type];
        if (ttl !== undefined) {
            const hit = cache.get(key);
            if (hit && hit.expires > Date.now()) return hit.value;
        }
        if (inflight.has(key)) return inflight.get(key);
        const promise = dispatch(type, normalizedArgs[0])
            .then((value) => {
                if (ttl !== undefined) cache.set(key, { expires: Date.now() + ttl, value });
                return value;
            })
            .finally(() => inflight.delete(key));
        inflight.set(key, promise);
        return promise;
    });

    signale.success("Multithreaded controller ready (workers fork lazily, max " + MAX_WORKERS + ")");
} else if (cluster.isWorker) {
    const signale = require("signale");
    const si = require("systeminformation");
    const { validateSysinfoCall } = require("./lib/sysinfoPolicy.js");

    signale.info("Multithread worker started at " + process.pid);

    process.on("message", async (msg) => {
        let parsed;
        try {
            parsed = JSON.parse(msg);
            // Defense in depth: re-validate in the worker so a
            // compromised primary message cannot call arbitrary si
            // properties either.
            const args = validateSysinfoCall(parsed.type, parsed.arg === undefined ? [] : [parsed.arg]);
            const res = await si[parsed.type](...args);
            process.send(JSON.stringify({ id: parsed.id, res }));
        } catch (err) {
            if (parsed && parsed.id !== undefined) {
                process.send(JSON.stringify({ id: parsed.id, error: String(err && err.message ? err.message : err) }));
            }
        }
    });
}
