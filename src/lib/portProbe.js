"use strict";

// Terminal port availability (Phase 12a): settings.port taken by
// another process used to leave a silently dead terminal (the ws
// server logged EADDRINUSE, the shell ran unreachable). Probe before
// spawning and fall back to the next free port; the renderer learns
// the actual port through getAppInfo, settings.json is not rewritten.
const net = require("net");

/**
 * @param {number} port
 * @param {string} [host]
 * @param {any} [netImpl] injectable for tests
 * @returns {Promise<boolean>}
 */
function isPortFree(port, host = "127.0.0.1", netImpl = net) {
    return new Promise((resolve) => {
        const server = netImpl.createServer();
        server.once("error", () => resolve(false));
        server.listen(port, host, () => {
            server.close(() => resolve(true));
        });
    });
}

/**
 * First free port at or after `start`, scanning at most `attempts`
 * ports. Returns null when the whole range is busy.
 * @param {number} start
 * @param {{ attempts?: number, probe?: (port: number) => Promise<boolean> }} [opts]
 * @returns {Promise<number|null>}
 */
async function findFreePort(start, opts = {}) {
    const attempts = opts.attempts ?? 100;
    const probe = opts.probe ?? ((port) => isPortFree(port));
    for (let i = 0; i < attempts; i++) {
        const port = start + i;
        if (port > 65535) return null;
        if (await probe(port)) return port;
    }
    return null;
}

module.exports = { isPortFree, findFreePort };
