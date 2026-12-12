import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { MAX_SHORTCUTS, DEFAULT_SHORTCUTS } = require("../../src/lib/shortcutsPolicy.js");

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
