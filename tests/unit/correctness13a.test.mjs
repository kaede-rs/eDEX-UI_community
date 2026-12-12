import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// Latent correctness guards that live in renderer/main code with no
// unit-testable module boundary; assert the guard shapes stay in
// place so a refactor cannot silently drop them.

function source(rel) {
    return fs.readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
}

test("extra tab onclose: identity guard, focus moves only for the visible tab", () => {
    const renderer = source("src/_renderer.js");
    assert.match(renderer, /if \(window\.term\[number\] !== extraTerm\) return;/);
    assert.match(renderer, /if \(window\.currentTerm === number\) window\.useAppShortcut\("PREVIOUS_TAB"\);/);
    // Client socket layer also notifies onclose exactly once.
    const terminal = source("src/classes/terminal.class.js");
    assert.match(terminal, /this\._notifyClose = \(e\) => \{\s*if \(this\._closeNotified\) return;/);
});

test("openSettings stub cannot recurse into itself", () => {
    const renderer = source("src/_renderer.js");
    assert.match(renderer, /if \(window\.openSettings === openSettingsStub\)/);
    assert.match(renderer, /Settings editor unavailable/);
});

test("uncaughtException handler is reentry-guarded and always exits", () => {
    const boot = source("src/_boot.js");
    assert.match(boot, /let uncaughtHandled = false;/);
    assert.match(boot, /if \(uncaughtHandled\) \{/);
    // Placeholder extra-tty slots ({}) have no close() to call.
    assert.match(boot, /typeof extraTtys\[key\]\.close === "function"/);
});

test("lockfile-rewriting install scripts are gone", () => {
    const pkg = JSON.parse(source("package.json"));
    assert.equal(pkg.scripts["install-linux"], undefined);
    assert.equal(pkg.scripts["install-windows"], undefined);
    // The documented setup is npm ci + electron-rebuild instead.
    assert.match(source("README.md"), /npm ci --prefix src/);
    assert.match(source("README.md"), /electron-rebuild -f -w node-pty/);
});
