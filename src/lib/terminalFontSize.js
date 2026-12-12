// Effective xterm font size: configured size divided by
// devicePixelRatio keeps physical glyph size at the upstream value
// under fractional Wayland scaling. See docs/history/PHASE-9.md.
/** @param {unknown} configured @param {unknown} devicePixelRatio @returns {number} */
function terminalFontSize(configured, devicePixelRatio) {
    const size = Number(configured) || 15;
    const scale = Number(devicePixelRatio);
    if (!Number.isFinite(scale) || scale <= 0) return size;
    return size / scale;
}

if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- lib dual-export for classic-script renderer
    /** @type {any} */ (window).terminalFontSize = terminalFontSize;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = { terminalFontSize };
}
