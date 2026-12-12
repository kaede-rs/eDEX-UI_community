// Terminal fit correction (upstream #302): certain resolutions need
// a cols/rows nudge on top of FitAddon's proposal. Keyed on the
// window's own size (Phase 12a), not screen.width/height: on
// multi-monitor/windowed setups the screen the window sits on is not
// the size the terminal actually has. Fullscreen is unchanged
// (inner size == display size there).
/**
 * @param {number} width window inner width (CSS px)
 * @param {number} height window inner height (CSS px)
 * @param {number} termFontSize configured terminal font size
 * @returns {{ x: number, y: number }} cols/rows correction
 */
function terminalFitCorrection(width, height, termFontSize) {
    const w = Math.round(width);
    const h = Math.round(height);
    let x = 1;
    let y = 0;
    if (w > 0 && h > 0) {
        /** @param {number} a @param {number} b @returns {number} */
        const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
        const d = gcd(w, h);
        if (d === 100) {
            y = 1;
            x = 3;
        }
        if (d === 256) x = 2;
    }
    if (termFontSize < 15) y = y - 1;
    return { x, y };
}

if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- lib dual-export for classic-script renderer
    /** @type {any} */ (window).terminalFitCorrection = terminalFitCorrection;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = { terminalFitCorrection };
}
