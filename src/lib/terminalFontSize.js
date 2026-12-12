// Effective xterm font size (Phase 9).
//
// Upstream eDEX-UI (Electron 12) ran through XWayland on Linux, where
// the renderer saw devicePixelRatio 1: the configured termFontSize
// (default 15) was also the physical glyph size. Electron 45 defaults
// to native Wayland, so on a fractionally scaled output (e.g. 1.25)
// the same 15 CSS px renders 18.75 physical px — the maintainer's "text
// slightly larger than upstream" (measured device cell 11x27 at scale
// 1.25 vs upstream's ~9x21). Dividing by devicePixelRatio keeps the
// physical size equal to the configured value at any scale, without
// rewriting the user's stored setting or theme value.
function terminalFontSize(configured, devicePixelRatio) {
    const size = Number(configured) || 15;
    const scale = Number(devicePixelRatio);
    if (!Number.isFinite(scale) || scale <= 0) return size;
    return size / scale;
}

if (typeof window !== "undefined") {
    window.terminalFontSize = terminalFontSize;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = { terminalFontSize };
}
