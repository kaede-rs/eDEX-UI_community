// Runtime-only 128-bit hex IDs via WebCrypto (renderer + Node).
function generateId() {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- lib dual-export for classic-script renderer
    /** @type {any} */ (window).generateId = generateId;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = { generateId };
}
