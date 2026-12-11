// Normalize a ws message frame to a string. ws 8 delivers every
// frame as a Buffer, even text frames (isBinary=false still yields
// a Buffer); ws 7 delivered strings. node-pty's write() and its
// flow-control string comparison expect the string ws 7 delivered,
// so a Buffer would silently skip pause/resume handling.
// Extracted from terminal.class.js in Phase 3 (was inline there
// since the Phase 2 ws bump); the one ws message handler in the
// app calls this before tty.write().
function normalizeWsMessage(msg) {
    return typeof msg === "string" ? msg : msg.toString();
}

module.exports = { normalizeWsMessage };
