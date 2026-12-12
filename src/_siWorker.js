// systeminformation worker, run via Electron utilityProcess.fork
// (Phase 11a). The old cluster.fork() workers relied on
// ELECTRON_RUN_AS_NODE, which the packaged RunAsNode fuse disables
// — utilityProcess is the supported replacement and also lighter
// than a full Electron process per worker.
const si = require("systeminformation");
const { validateSysinfoCall } = require("./lib/sysinfoPolicy.js");

process.parentPort.on("message", async (event) => {
    const msg = /** @type {any} */ (event.data);
    try {
        // Defense in depth: re-validate in the worker so a
        // compromised primary message cannot call arbitrary si
        // properties either.
        const args = validateSysinfoCall(msg.type, msg.arg === undefined ? [] : [msg.arg]);
        const res = await si[msg.type](...args);
        process.parentPort.postMessage({ id: msg.id, res });
    } catch (err) {
        if (msg && msg.id !== undefined) {
            process.parentPort.postMessage({
                id: msg.id,
                error: String(err instanceof Error ? err.message : err),
            });
        }
    }
});
