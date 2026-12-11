// Runtime-only unique IDs: modal element IDs and per-call IPC
// correlation IDs. nanoid was dropped in Phase 2 — it is ESM-only
// from v4, and crypto.randomUUID() does not exist on Electron 12's
// Node 14.16 (verified: typeof is "undefined"), so randomBytes
// (available since Node 0.10) is the portable base. 128 bits, hex
// encoded: safe in DOM ids, quoted JS strings and IPC channel names.
const crypto = require("crypto");

function generateId() {
    return crypto.randomBytes(16).toString("hex");
}

module.exports = { generateId };
