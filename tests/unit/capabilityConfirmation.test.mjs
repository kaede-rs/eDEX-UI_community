import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FsCapabilities } from "../../src/lib/fsCapabilities.js";
import { validateSettings } from "../../src/lib/validateSettings.js";
import {
    settingsChangeConfirmation,
    settingsChangeConfirmationReason,
    shellShortcutsNeedConfirmation,
} from "../../src/lib/confirmPolicy.js";
import { isAuthorizedTerminalClient, generateTerminalToken } from "../../src/lib/terminalAuth.js";

// Regressions: chained-listing capability escape,
// sensitive-dir deny, mount grant, confirmation policy, env
// denylist, settings validation holes, subprotocol token.

function makeTree() {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "edex-caps11-"));
    const home = path.join(base, "home");
    fs.mkdirSync(path.join(home, ".ssh"), { recursive: true });
    fs.mkdirSync(path.join(base, "etc"), { recursive: true });
    fs.writeFileSync(path.join(home, ".ssh", "id_rsa"), "key");
    fs.writeFileSync(path.join(home, ".bashrc"), "rc");
    fs.writeFileSync(path.join(base, "etc", "passwd"), "root:x");
    return { base, home };
}

test("fs capabilities: ancestor listing cannot chain into sibling dirs/files", () => {
    const { base, home } = makeTree();
    const caps = new FsCapabilities({ seedRoots: [home] });
    // Listing the ancestor (base) is display-only...
    const verdict = caps.canList(base);
    assert.equal(verdict.ok, true);
    assert.equal(verdict.grant, false);
    caps.recordListing(
        base,
        [
            { path: path.join(base, "etc"), isDirectory: true },
            { path: home, isDirectory: true },
        ],
        verdict.grant
    );
    // ...so its entries grant nothing: /etc-equivalent stays closed.
    assert.equal(caps.canList(path.join(base, "etc")).ok, false);
    assert.equal(caps.canRead(path.join(base, "etc", "passwd")), false);
});

test("fs capabilities: sensitive dirs denied even inside a granted root", () => {
    const { home } = makeTree();
    const caps = new FsCapabilities({ seedRoots: [home] });
    caps.recordListing(
        home,
        [
            { path: path.join(home, ".ssh"), isDirectory: true },
            { path: path.join(home, ".bashrc"), isFile: true },
        ],
        true
    );
    assert.equal(caps.canList(path.join(home, ".ssh")).ok, false);
    assert.equal(caps.canRead(path.join(home, ".ssh", "id_rsa")), false);
    assert.equal(caps.canWrite(path.join(home, ".ssh", "authorized_keys")), false);
    // .bashrc is readable after listing, but writing it needs the
    // main-side confirmation (persistence target).
    assert.equal(caps.canRead(path.join(home, ".bashrc")), true);
    assert.equal(caps.requiresWriteConfirmation(path.join(home, ".bashrc")), true);
    assert.equal(caps.requiresWriteConfirmation(path.join(home, "note.txt")), false);
});

test("fs capabilities: mounts grant nothing until grantMount picks one", () => {
    const { base, home } = makeTree();
    const caps = new FsCapabilities({ seedRoots: [home], mountRoots: [base] });
    assert.equal(caps.canList(base).grant, false);
    assert.equal(caps.grantMount(path.join(base, "etc"), true), false); // not a mount root
    assert.equal(caps.grantMount(base), false); // needs main-side confirmation
    assert.equal(caps.grantMount(base, true), true);
    assert.equal(caps.canList(path.join(base, "etc")).ok, true);
});

test("settings confirmation: only shell/shellArgs/env changes prompt", () => {
    const current = { shell: "bash", shellArgs: "", env: {}, theme: "tron" };
    assert.equal(settingsChangeConfirmationReason(current, { ...current, theme: "blade" }), null);
    assert.equal(settingsChangeConfirmationReason(current, { ...current, env: "" }), null);
    assert.equal(settingsChangeConfirmationReason(current, { ...current, shellArgs: [] }), null);
    assert.match(settingsChangeConfirmationReason(current, { ...current, shell: "zsh" }), /shell/);
    assert.match(settingsChangeConfirmationReason(current, { ...current, env: { FOO: "x" } }), /env/);
    assert.match(settingsChangeConfirmationReason(current, { ...current, shellArgs: "--login" }), /shellArgs/);
});

test("shell shortcut confirmation: on-disk set never prompts, additions do", () => {
    const onDisk = [
        { type: "app", trigger: "Ctrl+Shift+C", action: "COPY", enabled: true },
        { type: "shell", trigger: "Ctrl+Shift+Alt+Space", action: "neofetch", linebreak: true, enabled: false },
    ];
    assert.equal(shellShortcutsNeedConfirmation(onDisk, onDisk), false);
    assert.equal(
        shellShortcutsNeedConfirmation(onDisk, [
            ...onDisk,
            { type: "shell", trigger: "Ctrl+Alt+X", action: "id", enabled: true },
        ]),
        true
    );
});

test("validateSettings: env denylist, audioVolume NaN, IPv6 pingAddr, port floor", () => {
    assert.throws(() => validateSettings({ env: { LD_PRELOAD: "/tmp/x.so" } }), /not allowed/);
    assert.throws(() => validateSettings({ env: { NODE_OPTIONS: "--require /tmp/x" } }), /not allowed/);
    assert.throws(() => validateSettings({ env: { DYLD_INSERT_LIBRARIES: "/tmp/x" } }), /not allowed/);
    validateSettings({ env: { FOO: "bar" } });
    assert.throws(() => validateSettings({ audioVolume: NaN }), /audioVolume/);
    validateSettings({ pingAddr: "2606:4700:4700::1111" });
    validateSettings({ pingAddr: "1.1.1.1" });
    assert.throws(() => validateSettings({ port: 80 }), /1024-65529/);
    validateSettings({ port: 3000, externalIpLookup: false });
});

test("terminal token: URL query no longer authorizes, subprotocol does", () => {
    const token = generateTerminalToken();
    assert.equal(isAuthorizedTerminalClient({ remoteAddress: "127.0.0.1", url: `/?token=${token}` }, token), false);
    assert.equal(
        isAuthorizedTerminalClient({ remoteAddress: "127.0.0.1", protocols: `edex-terminal, ${token}` }, token),
        true
    );
});

test("confirmation: GeoIP opt-in and MaxMind credential changes prompt, values hidden", () => {
    const base = { shell: "bash", geoIpLookup: false, maxmindAccountId: "", maxmindLicenseKey: "" };
    assert.equal(settingsChangeConfirmation(base, { ...base }), null);
    const optIn = settingsChangeConfirmation(base, { ...base, geoIpLookup: true });
    assert.match(optIn.reason, /geoIpLookup/);
    const withKey = settingsChangeConfirmation(base, {
        ...base,
        maxmindAccountId: "123456",
        maxmindLicenseKey: "super-secret-key-value",
    });
    assert.match(withKey.reason, /maxmindLicenseKey/);
    assert.ok(!withKey.detail.includes("super-secret-key-value"));
    assert.ok(!withKey.detail.includes("123456"));
    assert.match(withKey.detail, /value not shown/);
    // No baseline: enabling GeoIP still prompts.
    assert.ok(settingsChangeConfirmation(null, { geoIpLookup: true }));
    assert.equal(settingsChangeConfirmation(null, { geoIpLookup: false }), null);
});
