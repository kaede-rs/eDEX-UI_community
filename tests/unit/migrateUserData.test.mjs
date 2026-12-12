import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { planUserDataMigration, migrateUserData } = require("../../src/lib/migrateUserData.js");

test("plan: copies allowlisted files, skips existing/symlink/unlisted", () => {
    const oldEntries = [
        { rel: "settings.json", type: "file" },
        { rel: "shortcuts.json", type: "file" },
        { rel: "themes", type: "dir" },
        { rel: "themes/custom.json", type: "file" },
        { rel: "themes/evil.json", type: "symlink" },
        { rel: "fonts/mine.woff2", type: "file" },
        { rel: "versions_log.json", type: "file" },
        { rel: "Cache/data", type: "file" },
    ];
    const newEntries = [{ rel: "shortcuts.json", type: "file" }];
    const { copies, skipped } = planUserDataMigration(oldEntries, newEntries);
    assert.deepEqual(copies, ["settings.json", "themes/custom.json", "fonts/mine.woff2"]);
    assert.ok(skipped.includes("shortcuts.json"));
    assert.ok(skipped.includes("themes/evil.json"));
    assert.ok(skipped.includes("versions_log.json"));
});

test("plan: nothing copies under a destination symlink dir", () => {
    const { copies } = planUserDataMigration(
        [
            { rel: "settings.json", type: "file" },
            { rel: "themes/custom.json", type: "file" },
        ],
        [{ rel: "themes", type: "symlink" }]
    );
    assert.deepEqual(copies, ["settings.json"]);
});

function tmpDirs() {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "edex-migrate-"));
    const oldDir = path.join(base, "eDEX-UI");
    const newDir = path.join(base, "eDEX-UI Community");
    fs.mkdirSync(oldDir, { recursive: true });
    return { base, oldDir, newDir };
}

test("migrate: copies settings/themes once, never overwrites, old untouched", () => {
    const { base, oldDir, newDir } = tmpDirs();
    try {
        fs.writeFileSync(path.join(oldDir, "settings.json"), '{"theme":"blade"}');
        fs.mkdirSync(path.join(oldDir, "themes"));
        fs.writeFileSync(path.join(oldDir, "themes", "custom.json"), "{}");
        fs.mkdirSync(path.join(newDir, "themes"), { recursive: true });
        fs.writeFileSync(path.join(newDir, "themes", "custom.json"), '{"mine":true}');
        const logs = [];
        const copied = migrateUserData(newDir, oldDir, (m) => logs.push(m));
        assert.deepEqual(copied, ["settings.json"]);
        assert.equal(fs.readFileSync(path.join(newDir, "settings.json"), "utf-8"), '{"theme":"blade"}');
        assert.equal(fs.readFileSync(path.join(newDir, "themes", "custom.json"), "utf-8"), '{"mine":true}');
        assert.ok(fs.existsSync(path.join(oldDir, "settings.json")));
        assert.ok(logs.some((l) => l.includes("copied 1 file")));
        // Second run: new settings exist, no-op.
        assert.deepEqual(
            migrateUserData(newDir, oldDir, () => {}),
            []
        );
    } finally {
        fs.rmSync(base, { recursive: true, force: true });
    }
});

test("migrate: symlinked source files and missing old settings are skipped", () => {
    const { base, oldDir, newDir } = tmpDirs();
    try {
        const outside = path.join(base, "outside.json");
        fs.writeFileSync(outside, "{}");
        fs.writeFileSync(path.join(oldDir, "settings.json"), "{}");
        fs.mkdirSync(path.join(oldDir, "themes"));
        fs.symlinkSync(outside, path.join(oldDir, "themes", "linked.json"));
        const copied = migrateUserData(newDir, oldDir, () => {});
        assert.deepEqual(copied, ["settings.json"]);
        assert.ok(!fs.existsSync(path.join(newDir, "themes", "linked.json")));

        const empty = tmpDirs();
        try {
            assert.deepEqual(
                migrateUserData(empty.newDir, empty.oldDir, () => {}),
                []
            );
        } finally {
            fs.rmSync(empty.base, { recursive: true, force: true });
        }
    } finally {
        fs.rmSync(base, { recursive: true, force: true });
    }
});
