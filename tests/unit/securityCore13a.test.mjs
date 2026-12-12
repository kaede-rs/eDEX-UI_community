import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { openPathVerdict } = require("../../src/lib/openPathPolicy.js");

// Phase 13a chunk 1 (security core): openPath allowlist, userData
// seed narrowing + protected dirs, confirmation queue, cwd grant
// cap, sensitive-name additions, write inode pinning, icon subset.

test("openPath: allowlisted document/media types open directly", () => {
    for (const name of [
        "report.pdf",
        "note.txt",
        "README.md",
        "data.json",
        "photo.JPG",
        "pic.webp",
        "song.flac",
        "movie.mkv",
        "archive.tar.gz",
        "font.woff2",
        "sheet.xlsx",
        "book.epub",
    ]) {
        assert.equal(openPathVerdict({ name, isDirectory: false }).action, "allow", name);
    }
    assert.equal(openPathVerdict({ name: "Documents", isDirectory: true }).action, "allow");
    assert.equal(openPathVerdict({ name: "photos.2024", isDirectory: true }).action, "allow");
});

test("openPath: executable/script/shortcut types are refused, incl. old denylist misses", () => {
    for (const name of [
        "evil.lnk",
        "evil.url",
        "evil.hta",
        "evil.js",
        "evil.vbs",
        "evil.wsf",
        "evil.reg",
        "evil.msc",
        "evil.cpl",
        "evil.scf",
        "evil.html",
        "evil.htm",
        "evil.svg",
        "evil.exe",
        "evil.ps1",
        "evil.sh",
        "evil.desktop",
        "evil.appimage",
        "evil.msi",
        "evil.jar",
        "evil.command",
        "evil.workflow",
        "setup.pkg",
        "disk.dmg",
        "report.pdf.exe",
    ]) {
        assert.equal(openPathVerdict({ name, isDirectory: false }).action, "deny", name);
    }
});

test("openPath: app bundles refused as directories, plain folders allowed", () => {
    for (const name of ["Safari.app", "App.APPX", "Bundle.msixbundle"]) {
        assert.equal(openPathVerdict({ name, isDirectory: true }).action, "deny", name);
    }
    // Bundle hiding behind a plain name: Contents/Info.plist marker.
    assert.equal(openPathVerdict({ name: "Innocent", isDirectory: true, hasInfoPlist: true }).action, "deny");
    assert.equal(openPathVerdict({ name: "Innocent", isDirectory: true, hasInfoPlist: false }).action, "allow");
});

test("openPath: unknown and extensionless types need confirmation", () => {
    for (const name of ["data.xyz123", "main.py", "script.rb", "LICENSE", ".bashrc", "Makefile"]) {
        const verdict = openPathVerdict({ name, isDirectory: false });
        assert.equal(verdict.action, "confirm", name);
    }
    assert.equal(openPathVerdict({ name: "data.xyz123", isDirectory: false }).extension, ".xyz123");
    assert.equal(openPathVerdict({ name: "LICENSE", isDirectory: false }).extension, "");
});

test("openPath: executable bit refused on POSIX even when allowlisted", () => {
    assert.equal(
        openPathVerdict({ name: "note.txt", isDirectory: false, executableBit: true, platform: "linux" }).action,
        "deny"
    );
    assert.equal(
        openPathVerdict({ name: "note.txt", isDirectory: false, executableBit: true, platform: "win32" }).action,
        "allow"
    );
    assert.equal(
        openPathVerdict({ name: "note.txt", isDirectory: false, executableBit: false, platform: "linux" }).action,
        "allow"
    );
});
