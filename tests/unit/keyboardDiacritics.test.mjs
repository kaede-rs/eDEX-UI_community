import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Keyboard } = require("../../src/classes/keyboard.class.js");

// Parity fixture captured from the original switch implementations:
// every BMP code point was run through each diacritic method and
// the non-identity mappings recorded. The table conversion must
// reproduce this exactly — mapped chars map, everything else is
// identity, including multi-char and non-string inputs.
const fixture = JSON.parse(fs.readFileSync(new URL("./fixtures/diacritics.json", import.meta.url), "utf8"));
const kb = Object.create(Keyboard.prototype);

for (const [method, mapping] of Object.entries(fixture)) {
    test(`keyboard ${method}: exhaustive BMP parity with captured mapping`, () => {
        for (let cp = 0; cp <= 0xffff; cp++) {
            const ch = String.fromCharCode(cp);
            const expected = Object.hasOwn(mapping, ch) ? mapping[ch] : ch;
            assert.equal(kb[method](ch), expected, `${method}(${JSON.stringify(ch)})`);
        }
        for (const input of ["", "ab", "aa", "ESCAPED", undefined, null, 0, 1]) {
            assert.equal(kb[method](input), input, `${method}(${String(input)}) identity`);
        }
    });
}
