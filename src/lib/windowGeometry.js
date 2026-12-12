"use strict";

// Window geometry planning (Phase 8).
//
// Phase 7 sized the fullscreen window from display.workArea, trusting
// Electron to report it in DIP. On the maintainer's Hyprland machine the UI
// still overflowed the output (right/bottom cropped, oversized vh
// text): the reported geometry there does not match the logical size
// the compositor actually gives the window, so any explicit
// width/height derived from it is wrong in the same way bounds+1 was.
//
// Robust reading method: for the default fullscreen mode, pass NO
// explicit geometry and let the compositor size the fullscreen
// window. The renderer's CSS layout (%/vh) then works from the real
// innerWidth/innerHeight. Explicit workArea geometry is kept only for
// windowed / non-forced-fullscreen modes, where fitting the work
// area is the goal and the compositor does not decide.
//
// The one place no-geometry fails is a display with no window
// manager (Xvfb in CI/VM): fullscreen is accepted but the window
// stays at Electron's 800x600 default. needsGeometryFallback detects
// that case — window far smaller than the display AND aspect ratio
// not matching the display — without second-guessing a compositor
// that fullscreened us to a logical size smaller than the reported
// workArea (fractional scaling: aspect matches, so no fallback).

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
