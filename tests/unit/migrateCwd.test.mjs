import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { migrateSettingsCwd } = require("../../src/lib/migrateCwd.js");

const userData = "/home/example/.config/eDEX-UI";
const home = "/home/example";

test("old config-dir default migrates to home", () => {
    const settings = { cwd: userData };
    assert.equal(migrateSettingsCwd(settings, userData, home), true);
    assert.equal(settings.cwd, home);
});

test("trailing slash on the old default still migrates", () => {
    const settings = { cwd: userData + "/" };
    assert.equal(migrateSettingsCwd(settings, userData, home), true);
    assert.equal(settings.cwd, home);
});

test("deliberately set cwd is never overridden", () => {
    for (const cwd of ["/home/example/projects", "/tmp", home, "/home/example/.config"]) {
        const settings = { cwd };
        assert.equal(migrateSettingsCwd(settings, userData, home), false, cwd);
        assert.equal(settings.cwd, cwd);
    }
});

test("missing or non-string cwd is left alone", () => {
    assert.equal(migrateSettingsCwd({}, userData, home), false);
    assert.equal(migrateSettingsCwd({ cwd: 42 }, userData, home), false);
    assert.equal(migrateSettingsCwd(null, userData, home), false);
});

test("no-op when home is the config dir", () => {
    const settings = { cwd: userData };
    assert.equal(migrateSettingsCwd(settings, userData, userData), false);
    assert.equal(settings.cwd, userData);
});
