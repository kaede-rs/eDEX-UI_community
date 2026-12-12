"use strict";

// Window geometry: forced fullscreen passes no explicit geometry
// (compositor decides); explicit workArea only for windowed/no-WM.
// See docs/history/PHASE-8.md.
/** @param {any} settings @param {any} display @returns {any} */
function planWindowGeometry(settings, display) {
    if (settings.forceFullscreen) {
        // Compositor decides. Only x/y are passed when a non-primary
        // monitor is selected, so the window opens on that output
        // before going fullscreen; width/height stay unset.
        const bounds =
            display.bounds.x !== 0 || display.bounds.y !== 0 ? { x: display.bounds.x, y: display.bounds.y } : null;
        return { fullscreen: true, bounds };
    }
    return { fullscreen: false, bounds: { ...display.workArea } };
}

/** @param {any} settings @param {any} display @param {any} winBounds @returns {boolean} */
function needsGeometryFallback(settings, display, winBounds) {
    if (!settings.forceFullscreen) return false;
    const { width, height } = display.workArea;
    if (winBounds.width >= width * 0.9 && winBounds.height >= height * 0.9) return false;
    const displayAspect = width / height;
    const winAspect = winBounds.width / winBounds.height;
    // A compositor fullscreen at fractional scale is smaller than the
    // reported workArea but keeps the display aspect — trust it.
    // The no-WM 800x600 default does not match a 16:9 display.
    return Math.abs(winAspect - displayAspect) / displayAspect > 0.03;
}

module.exports = { planWindowGeometry, needsGeometryFallback };
