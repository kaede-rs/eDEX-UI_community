// Runtime-only unique IDs: modal element IDs and per-call IPC
// correlation IDs. nanoid was dropped in Phase 2 — it is ESM-only
// from v4, and crypto.randomUUID() does not exist on Electron 12's
// Node 14.16 (verified: typeof is "undefined"). Phase 5a: the renderer
// can no longer require("crypto"), so this uses the WebCrypto
// getRandomValues available in every Chromium (and in Node 19+) instead
// — same 128 bits, hex encoded: safe in DOM ids, quoted JS strings and
// IPC channel names. Loaded as a classic script in ui.html (sets
// window.generateId) and required by Node unit tests (module.exports).
function generateId() {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

if (typeof window !== "undefined") {
    window.generateId = generateId;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = { generateId };
}
