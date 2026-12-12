// ws 8 delivers Buffer frames; node-pty flow control expects the
// string ws 7 delivered.
/** @param {any} msg @returns {string} */
function normalizeWsMessage(msg) {
    return typeof msg === "string" ? msg : msg.toString();
}

module.exports = { normalizeWsMessage };
