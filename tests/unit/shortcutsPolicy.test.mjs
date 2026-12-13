import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MAX_SHORTCUTS, DEFAULT_SHORTCUTS } = require("../../src/lib/shortcutsPolicy.ts");
const { registerShortcuts } = require("../../src/bridge/shortcuts.ts");
const { registerSettings } = require("../../src/bridge/settings.ts");

test("default shortcuts fit under the registration cap with headroom", () => {
    assert.ok(DEFAULT_SHORTCUTS.length <= MAX_SHORTCUTS);
    // A user shortcuts.json with hundreds of custom entries must
    // not be rejected wholesale (real-machine regression: cap was
    // 128 and every focus event re-warned).
    assert.ok(MAX_SHORTCUTS >= 512);
});

test("default shortcuts are well-formed", () => {
    for (const s of DEFAULT_SHORTCUTS) {
        assert.ok(s.type === "app" || s.type === "shell");
        assert.equal(typeof s.trigger, "string");
        assert.equal(typeof s.action, "string");
    }
});

// An oversized shortcuts.json must truncate to the cap with one
// warning, never reject: rejecting blocked registration (and
// re-warned on every focus, which re-registers).
function appShortcuts(count) {
    return Array.from({ length: count }, (_, i) => ({
        type: "app",
        trigger: `Ctrl+Alt+F${i}`,
        action: "COPY",
        enabled: true,
    }));
}

function fakeCtx(onDisk, warnings) {
    const handlers = {};
    return {
        handlers,
        ctx: {
            ipc: {},
            handle: (_ipc, channel, fn) => {
                handlers[channel] = fn;
            },
            readJsonFile: () => onDisk,
            shortcutsFile: "shortcuts.json",
            confirmInMain: async () => true,
            reject: (message) => {
                throw new Error(message);
            },
            globalShortcut: { unregisterAll() {}, register: () => true },
            signale: { warn: (message) => warnings.push(message) },
            win: null,
        },
    };
}

test("registerAll truncates over-cap lists instead of rejecting, warns once", async () => {
    const list = appShortcuts(MAX_SHORTCUTS + 1);
    const warnings = [];
    const { handlers, ctx } = fakeCtx(list, warnings);
    registerShortcuts(ctx);
    const registerAll = handlers["edex:shortcuts:registerAll"];

    const first = await registerAll(null, list);
    assert.equal(first.registered.length, MAX_SHORTCUTS);
    assert.equal(first.registered.at(-1), list[MAX_SHORTCUTS - 1].trigger);
    assert.ok(!first.registered.includes(list[MAX_SHORTCUTS].trigger));

    // Focus re-registers the same list; still no second warning.
    const second = await registerAll(null, list);
    assert.equal(second.registered.length, MAX_SHORTCUTS);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], new RegExp(`only the first ${MAX_SHORTCUTS}`));
});

test("registerAll at the cap does not warn; non-array still rejects", async () => {
    const warnings = [];
    const { handlers, ctx } = fakeCtx([], warnings);
    registerShortcuts(ctx);
    const registerAll = handlers["edex:shortcuts:registerAll"];

    const atCap = await registerAll(null, appShortcuts(MAX_SHORTCUTS));
    assert.equal(atCap.registered.length, MAX_SHORTCUTS);
    assert.equal(warnings.length, 0);
    await assert.rejects(() => registerAll(null, "nope"), /shortcuts must be an array/);
});

test("getShortcuts truncates over-cap lists, warns once", () => {
    const list = appShortcuts(MAX_SHORTCUTS + 5);
    const warnings = [];
    const { handlers, ctx } = fakeCtx(list, warnings);
    registerSettings(ctx);
    const getShortcuts = handlers["edex:settings:getShortcuts"];

    const first = getShortcuts();
    assert.equal(first.length, MAX_SHORTCUTS);
    assert.equal(first[0], list[0]);
    assert.equal(first.at(-1), list[MAX_SHORTCUTS - 1]);
    assert.equal(getShortcuts().length, MAX_SHORTCUTS);
    assert.equal(warnings.length, 1);
});
