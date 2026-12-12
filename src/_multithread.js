const cluster = require("cluster");

if (cluster.isPrimary) {
    const electron = require("electron");
    const ipc = electron.ipcMain;
    const signale = require("signale");
    // Also, leave a core available for the renderer process
    const osCPUs = require("os").cpus().length - 1;
    // See #904
    const numCPUs = osCPUs > 7 ? 7 : osCPUs;

    const si = require("systeminformation");
    const { handle } = require("./lib/ipcGuard.js");
    const { validateSysinfoCall } = require("./lib/sysinfoPolicy.js");

    cluster.setupPrimary({
        exec: require("path").join(__dirname, "_multithread.js"),
    });

    const workers = [];
    cluster.on("fork", (worker) => {
        workers.push(worker.id);
    });

    for (let i = 0; i < numCPUs; i++) {
        cluster.fork();
    }

    signale.success("Multithreaded controller ready");

    let lastID = 0;

    function dispatch(type, id, arg) {
        let selectedID = lastID + 1;
        if (selectedID > numCPUs - 1) selectedID = 0;

        cluster.workers[workers[selectedID]].send(
            JSON.stringify({
                id,
                type,
                arg,
            })
        );

        lastID = selectedID;
    }

    const queue = {};
    let requestID = 0;
    // Bridge (Phase 5a): the renderer calls window.edex.sysinfo.call(type,
    // ...args) and awaits the result. Phase 10a: explicit allowlist +
    // argument schemas (lib/sysinfoPolicy.js) — the old check
    // `if (!si[type])` happily called inherited properties such as
    // "constructor". Sender validation comes from lib/ipcGuard.js.
    handle(ipc, "edex:sysinfo:call", async (e, type, ...args) => {
        let normalizedArgs;
        try {
            normalizedArgs = validateSysinfoCall(type, args);
        } catch (err) {
            signale.warn(`Illegal request for systeminformation: ${err.message}`);
            throw err;
        }

        if (workers.length <= 0) {
            return si[type](...normalizedArgs);
        }
        const id = ++requestID;
        return new Promise((resolve, reject) => {
            queue[id] = { resolve, reject };
            dispatch(type, id, normalizedArgs[0]);
        });
    });

    cluster.on("message", (worker, msg) => {
        let parsed;
        try {
            parsed = JSON.parse(msg);
        } catch {
            return;
        }
        const pending = queue[parsed.id];
        if (pending) {
            delete queue[parsed.id];
            if (parsed.error) pending.reject(new Error(parsed.error));
            else pending.resolve(parsed.res);
        }
    });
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
