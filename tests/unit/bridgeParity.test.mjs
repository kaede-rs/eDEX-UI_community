import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { computeTerminalColors } = require("../../src/lib/terminalColors.ts");
const { defaultSettings } = require("../../src/lib/bootDefaults.ts");
const Color = require("../../src/node_modules/color").default;

test("computeTerminalColors returns 16 hex entries, fallback filter", () => {
    const out = computeTerminalColors(Color, null, "rgb(170, 207, 209)");
    assert.equal(Object.keys(out).length, 16);
    for (const v of Object.values(out)) assert.match(v, /^#[0-9A-Fa-f]{6}$/);
});

test("computeTerminalColors rejects bad themeColor and NaN filter steps", () => {
    assert.throws(() => computeTerminalColors(Color, null, "rgb(999, 0, 0)"));
    assert.throws(() => computeTerminalColors(Color, null, "red"));
    const out = computeTerminalColors(Color, ["lighten(NaN)"], "rgb(1, 2, 3)");
    for (const v of Object.values(out)) assert.match(v, /^#[0-9A-Fa-f]{6}$/);
    const custom = computeTerminalColors(Color, ["negate()", "mix(0.5)"], "rgb(1, 2, 3)");
    assert.equal(Object.keys(custom).length, 16);
});

test("defaultSettings shape is stable", () => {
    const d = defaultSettings("/home/tester", "linux");
    assert.equal(d.shell, "bash");
    assert.equal(d.cwd, "/home/tester");
    assert.equal(d.port, 3000);
    assert.equal(d.geoIpLookup, false); // opt-in only (Phase 16)
    assert.equal(d.maxmindAccountId, "");
    assert.equal(d.maxmindLicenseKey, "");
    assert.equal(defaultSettings("C:\\Users\\t", "win32").shell, "powershell.exe");
});

test("preload channels all have main handlers (parity)", () => {
    const preload = fs.readFileSync(new URL("../../src/preload.ts", import.meta.url), "utf8");
    const bridgeDir = new URL("../../src/bridge/", import.meta.url);
    const bridge = fs
        .readdirSync(bridgeDir)
        .filter((f) => f.endsWith(".ts"))
        .map((f) => fs.readFileSync(new URL(f, bridgeDir), "utf8"))
        .join("");
    const main =
        fs.readFileSync(new URL("../../src/_boot.ts", import.meta.url), "utf8") +
        fs.readFileSync(new URL("../../src/_multithread.ts", import.meta.url), "utf8") +
        bridge;
    const invoked = new Set();
    for (const m of preload.matchAll(/(?:invoke|send)\("([a-z]+)",\s*"([A-Za-z]+)"/g)) {
        invoked.add(`edex:${m[1]}:${m[2]}`);
    }
    assert.ok(invoked.size > 40, `expected many channels, got ${invoked.size}`);
    for (const channel of invoked) {
        assert.ok(main.includes(`"${channel}"`), `no main handler for ${channel}`);
    }
    // Subscriptions: window/shortcuts/fs events are sent from main.
    for (const channel of [
        "edex:window:resize",
        "edex:window:leave-full-screen",
        "edex:shortcuts:trigger",
        "edex:fs:changed",
        "edex:sysinfo:update",
    ]) {
        assert.ok(preload.includes(channel) && main.includes(channel), channel);
    }
});

test("settings overrides register with the other handlers, before initApp", () => {
    // The renderer calls getThemeOverride/getKbOverride during
    // boot; registering them at the end of initApp raced that
    // call and left a blank window ("No handler registered").
    const boot = fs.readFileSync(new URL("../../src/_boot.ts", import.meta.url), "utf8");
    const calls = [...boot.matchAll(/^registerSettingsOverrides\(ctx\);$/gm)];
    assert.equal(calls.length, 1, "registerSettingsOverrides must be called exactly once, at top level");
    const overridesAt = calls[0].index;
    assert.ok(overridesAt > boot.indexOf("registerSettings(ctx);"), "after registerSettings");
    assert.ok(overridesAt < boot.indexOf("async function initApp"), "before initApp, with the other handlers");
});
