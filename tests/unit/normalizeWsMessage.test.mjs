import { test } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { normalizeWsMessage } = require("../../src/lib/normalizeWsMessage.js");

test("normalizeWsMessage passes strings through unchanged", () => {
    assert.equal(normalizeWsMessage("ls -la\n"), "ls -la\n");
    assert.equal(normalizeWsMessage(""), "");
});

test("normalizeWsMessage decodes Buffer frames to strings", () => {
    assert.equal(normalizeWsMessage(Buffer.from("echo hi\n")), "echo hi\n");
    assert.equal(normalizeWsMessage(Buffer.from("")), "");
});

test("normalizeWsMessage decodes multibyte UTF-8 Buffers", () => {
    // A split multi-byte sequence must not come back mojibake.
    assert.equal(normalizeWsMessage(Buffer.from("héllo 🌍\n", "utf8")), "héllo 🌍\n");
});

test("normalizeWsMessage returns a string (never a Buffer)", () => {
    assert.equal(typeof normalizeWsMessage(Buffer.from("x")), "string");
    assert.equal(typeof normalizeWsMessage("x"), "string");
});
