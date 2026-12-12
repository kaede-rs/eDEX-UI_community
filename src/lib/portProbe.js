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

/**
 * @param {unknown} err
 * @returns {boolean} whether err is a bind conflict worth retrying
 * on the next port (the probe->bind TOCTOU window: another process
 * can take the probed port before the terminal server binds it)
 */
function isBindConflict(err) {
    return !!err && typeof err === "object" && /** @type {NodeJS.ErrnoException} */ (err).code === "EADDRINUSE";
}

/**
 * Run attempt(port) for each candidate port until one succeeds.
 * Only bind conflicts advance to the next port; any other failure
 * propagates immediately (retrying a broken shell spawn on ten
 * ports helps nobody). Exhaustion returns port/value null with the
 * last bind error, so the caller can fail with guidance.
 * @template T
 * @param {number[]} ports candidate ports in order
 * @param {(port: number) => Promise<T>} attempt
 * @returns {Promise<{ port: number, value: T, error: null } | { port: null, value: null, error: Error | null }>}
 */
async function attemptPorts(ports, attempt) {
    /** @type {Error | null} */
    let lastError = null;
    for (const port of ports) {
        try {
            return { port, value: await attempt(port), error: null };
        } catch (err) {
            if (!isBindConflict(err)) throw err;
            lastError = /** @type {Error} */ (err);
        }
    }
    return { port: null, value: null, error: lastError };
}

module.exports = { isPortFree, findFreePort, isBindConflict, attemptPorts };
