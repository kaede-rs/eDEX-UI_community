// Strip terminal escape/control sequences from clipboard text
// before it is typed into the shell (Phase 12a). A pasted
// ESC[201~ would end bracketed paste early and let the rest of the
// clipboard execute as keystrokes; other C0 controls (\x03, \x15,
// ESC, ...) are keystrokes too. Newlines and tabs are kept —
// multiline paste keeps its confirm/bracketed-paste flow in
// terminal.class.js, and single-line text passes through unchanged.
/** @param {string} text @returns {string} */
function sanitizePasteText(text) {
    /* eslint-disable no-control-regex -- matching controls is the point */
    return String(text)
        .replace(/\u001b\[20[01]~/g, "")
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
    /* eslint-enable no-control-regex */
}

if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- lib dual-export for classic-script renderer
    /** @type {any} */ (window).sanitizePasteText = sanitizePasteText;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = { sanitizePasteText };
}
