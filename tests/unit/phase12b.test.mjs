import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mirrorAssetsAsync, mirrorDecision } from "../../src/lib/assetMirror.js";

// Phase 12b performance: async asset mirror (boot path), aggregated
// sysinfo polling, filesystem row diff.

test("mirrorDecision: copy missing/bundle-updated, preserve user edits, skip identical", () => {
    assert.deepEqual(mirrorDecision("a", null, undefined), { action: "copy", recordHash: "a" });
    assert.deepEqual(mirrorDecision("b", "a", "a"), { action: "copy", recordHash: "b" });
    assert.deepEqual(mirrorDecision("b", "mine", "a"), { action: "preserve", recordHash: null });
    assert.deepEqual(mirrorDecision("b", "legacy", undefined), { action: "preserve", recordHash: "b" });
    assert.deepEqual(mirrorDecision("a", "a", "a"), { action: "skip", recordHash: null });
    assert.deepEqual(mirrorDecision("a", "a", undefined), { action: "skip", recordHash: "a" });
});

test("mirrorAssetsAsync matches sync semantics: fresh copy, user edit preserved, bundle update applied", async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "edex-mirror12b-"));
    const src = path.join(base, "src");
    const dest = path.join(base, "dest");
    fs.mkdirSync(src);
    // dest does not exist yet: async mirror creates it.
    fs.writeFileSync(path.join(src, "tron.json"), '{"v":1}');
    await mirrorAssetsAsync(src, dest);
    assert.equal(fs.readFileSync(path.join(dest, "tron.json"), "utf-8"), '{"v":1}');
    fs.writeFileSync(path.join(dest, "tron.json"), '{"v":1,"mine":true}');
    fs.writeFileSync(path.join(src, "tron.json"), '{"v":2}');
    await mirrorAssetsAsync(src, dest);
    assert.equal(fs.readFileSync(path.join(dest, "tron.json"), "utf-8"), '{"v":1,"mine":true}');
    fs.writeFileSync(path.join(src, "blade.json"), '{"v":1}');
    await mirrorAssetsAsync(src, dest);
    fs.writeFileSync(path.join(src, "blade.json"), '{"v":2}');
    await mirrorAssetsAsync(src, dest);
    assert.equal(fs.readFileSync(path.join(dest, "blade.json"), "utf-8"), '{"v":2}');
});
