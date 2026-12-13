import { test } from "node:test";
import assert from "node:assert/strict";
import { generateId } from "../../src/lib/generateId.ts";

// Pins the Phase 2 nanoid replacement: 32 lowercase hex chars from
// WebCrypto getRandomValues (Phase 5a; randomBytes before that —
// randomUUID does not exist on Electron 12's Node 14.16, so the format
// must stay hex until the runtime is Node 22+; do not "fix" it to
// randomUUID silently).

test("generateId returns a 32-char lowercase hex string", () => {
    assert.match(generateId(), /^[0-9a-f]{32}$/);
});

test("generateId returns 1000 unique ids", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => generateId()));
    assert.equal(ids.size, 1000);
});

test("generateId output is safe as an IPC channel suffix", () => {
    assert.match("systeminformation-reply-" + generateId(), /^systeminformation-reply-[0-9a-f]{32}$/);
});
