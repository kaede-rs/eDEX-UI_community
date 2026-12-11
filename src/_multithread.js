const cluster = require("cluster");

if (cluster.isMaster) {
    const electron = require("electron");
    const ipc = electron.ipcMain;
    const signale = require("signale");
    // Also, leave a core available for the renderer process
    const osCPUs = require("os").cpus().length - 1;
    // See #904
    const numCPUs = osCPUs > 7 ? 7 : osCPUs;

    const si = require("systeminformation");

    cluster.setupMaster({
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

    var lastID = 0;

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

    var queue = {};
    var requestID = 0;
    // Bridge (Phase 5a): the renderer calls window.edex.sysinfo.call(type,
    // ...args) and awaits the result. Main generates the request id now
    // (the renderer no longer supplies one), and the worker reply resolves
    // the invoke promise directly instead of sending to a webContents.
    ipc.handle("edex:sysinfo:call", async (e, type, ...args) => {
        if (!si[type]) {
            // Keep the existing allowlist check: it is the trust boundary
            // for this method. Warn and resolve undefined (the old code
            // never replied at all, hanging the caller).
            signale.warn("Illegal request for systeminformation");
            return undefined;
        }

        if (args.length > 1 || workers.length <= 0) {
            return si[type](...args);
        }
        const id = ++requestID;
        return new Promise((resolve) => {
            queue[id] = resolve;
            dispatch(type, id, args[0]);
        });
    });

    cluster.on("message", (worker, msg) => {
        msg = JSON.parse(msg);
        const resolve = queue[msg.id];
        if (resolve) {
            delete queue[msg.id];
            resolve(msg.res);
        }
    });
} else if (cluster.isWorker) {
    const signale = require("signale");
    const si = require("systeminformation");

    signale.info("Multithread worker started at " + process.pid);

    process.on("message", (msg) => {
        msg = JSON.parse(msg);
        si[msg.type](msg.arg).then((res) => {
            process.send(
                JSON.stringify({
                    id: msg.id,
                    res,
                })
            );
        });
    });
}
