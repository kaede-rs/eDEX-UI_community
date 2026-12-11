import { test } from "node:test";
import assert from "node:assert/strict";
import matchIcon from "../../src/assets/misc/file-icons-match.js";

// Expected values verified by running matchIcon (2026-12-12), not
// copied from the research plan: the plan guessed ".gitignore" ->
// "git" and "README.md" -> "book"; the function actually returns
// "gear" and "markdown" (an earlier .md rule fires first). These
// tests pin the real behaviour.

test("matchIcon maps known extensions", () => {
    assert.equal(matchIcon("index.js"), "js");
    assert.equal(matchIcon("app.ts"), "ts");
    assert.equal(matchIcon("main.py"), "python");
    assert.equal(matchIcon("style.css"), "css3");
    assert.equal(matchIcon("data.json"), "json");
    assert.equal(matchIcon("photo.png"), "image");
    assert.equal(matchIcon("archive.zip"), "zip");
});

test("matchIcon maps directories, dotfiles and bare names", () => {
    assert.equal(matchIcon("node_modules"), "node");
    assert.equal(matchIcon(".gitignore"), "gear");
    assert.equal(matchIcon(".env"), "dotenv");
    assert.equal(matchIcon(".dockerignore"), "docker");
    assert.equal(matchIcon("Dockerfile"), "docker");
    assert.equal(matchIcon("Makefile"), "checklist");
    assert.equal(matchIcon("LICENSE"), "book");
});

test("matchIcon is case-insensitive", () => {
    assert.equal(matchIcon("README.md"), "markdown");
    assert.equal(matchIcon("readme.md"), "markdown");
    assert.equal(matchIcon("CHANGELOG.md"), "markdown");
});

test("matchIcon works on paths, not just basenames", () => {
    assert.equal(matchIcon("src/index.ts"), "ts");
    assert.equal(matchIcon("test.spec.js"), "js");
});

test("matchIcon returns undefined for unknown files", () => {
    assert.equal(matchIcon("unknown.xyz123"), undefined);
});
