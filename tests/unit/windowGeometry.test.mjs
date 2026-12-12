import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { planWindowGeometry, needsGeometryFallback } = require("../../src/lib/windowGeometry.js");

const primary = {
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor: 1.25,
};
const secondary = {
    bounds: { x: 1920, y: 0, width: 1920, height: 1080 },
    workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
    scaleFactor: 1,
};

test("forced fullscreen passes no explicit geometry (compositor decides)", () => {
    assert.deepEqual(planWindowGeometry({ forceFullscreen: true }, primary), {
        fullscreen: true,
        bounds: null,
    });
});

test("forced fullscreen on a secondary monitor passes only x/y", () => {
    assert.deepEqual(planWindowGeometry({ forceFullscreen: true }, secondary), {
        fullscreen: true,
        bounds: { x: 1920, y: 0 },
    });
});

test("windowed mode fits the work area explicitly", () => {
    assert.deepEqual(planWindowGeometry({ forceFullscreen: false, allowWindowed: true }, secondary), {
        fullscreen: false,
        bounds: { x: 1920, y: 0, width: 1920, height: 1040 },
    });
});

test("fallback fires for the no-WM 800x600 default on a 16:9 display", () => {
    assert.equal(needsGeometryFallback({ forceFullscreen: true }, primary, { width: 800, height: 600 }), true);
});

test("no fallback when compositor fullscreened at fractional scale (aspect matches)", () => {
    // Reported workArea 1920x1080, logical fullscreen 1536x864 (scale 1.25)
    // or 960x540 (scale 2): smaller, but aspect identical — trust it.
    assert.equal(needsGeometryFallback({ forceFullscreen: true }, primary, { width: 1536, height: 864 }), false);
    assert.equal(needsGeometryFallback({ forceFullscreen: true }, primary, { width: 960, height: 540 }), false);
});

test("no fallback when the window already covers the work area", () => {
    assert.equal(needsGeometryFallback({ forceFullscreen: true }, primary, { width: 1919, height: 1079 }), false);
});

test("no fallback outside forced-fullscreen mode", () => {
    assert.equal(needsGeometryFallback({ forceFullscreen: false }, primary, { width: 800, height: 600 }), false);
});
