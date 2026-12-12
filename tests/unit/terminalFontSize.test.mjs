import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { terminalFontSize } = require("../../src/lib/terminalFontSize.js");

test("DPR 1 keeps the configured size (upstream XWayland behaviour)", () => {
    assert.equal(terminalFontSize(15, 1), 15);
    assert.equal(terminalFontSize(18, 1), 18);
});

test("fractional scaling keeps the physical size at the configured value", () => {
    assert.equal(terminalFontSize(15, 1.25), 12);
    assert.equal(terminalFontSize(15, 1.5), 10);
    assert.equal(terminalFontSize(18, 1.25), 14.4);
});

test("invalid configured size falls back to the upstream default 15", () => {
    assert.equal(terminalFontSize(undefined, 1), 15);
    assert.equal(terminalFontSize(0, 1.25), 12);
    assert.equal(terminalFontSize("nope", 1), 15);
});

test("invalid devicePixelRatio leaves the size untouched", () => {
    assert.equal(terminalFontSize(15, undefined), 15);
    assert.equal(terminalFontSize(15, 0), 15);
    assert.equal(terminalFontSize(15, Number.NaN), 15);
});
