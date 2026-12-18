import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { DIACRITIC_TABLES } = require("../../src/renderer/components/keyboardState.ts");

// Parity fixture captured from the original switch implementations:
// every BMP code point was run through each diacritic method and
// the non-identity mappings recorded. The table conversion must
// reproduce this exactly — mapped chars map, everything else is
// identity, including multi-char and non-string inputs. compose()
// in Keyboard.svelte is `table.has(char) ? table.get(char) : char`,
// mirrored here against the exported tables.
const fixture = JSON.parse(fs.readFileSync(new URL("./fixtures/diacritics.json", import.meta.url), "utf8"));

function compose(method, char) {
    const table = DIACRITIC_TABLES[method];
    assert.ok(table instanceof Map, `DIACRITIC_TABLES.${method} exists`);
    return table.has(char) ? table.get(char) : char;
}

for (const [method, mapping] of Object.entries(fixture)) {
    test(`keyboard ${method}: exhaustive BMP parity with captured mapping`, () => {
        for (let cp = 0; cp <= 0xffff; cp++) {
            const ch = String.fromCharCode(cp);
            const expected = Object.hasOwn(mapping, ch) ? mapping[ch] : ch;
            assert.equal(compose(method, ch), expected, `${method}(${JSON.stringify(ch)})`);
        }
        for (const input of ["", "ab", "aa", "ESCAPED", undefined, null, 0, 1]) {
            assert.equal(compose(method, input), input, `${method}(${String(input)}) identity`);
        }
    });
}
