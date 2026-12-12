"use strict";

// Atomic config writes (Phase 12a): write to a temp file in the same
// directory, then rename over the target. A crash/power loss mid-write
// leaves either the old file or the new one, never a truncated
// settings.json that loadSettings would have to discard wholesale.
// Same-directory temp keeps rename on one filesystem (atomic on
// POSIX; libuv uses MoveFileEx+REPLACE_EXISTING on Windows).
const fs = require("fs");

let tmpSeq = 0;

/** @param {string} filePath @returns {string} */
function tmpPathFor(filePath) {
    return `${filePath}.tmp-${process.pid}-${++tmpSeq}`;
}

/**
 * @param {string} filePath
 * @param {string} content
 * @param {any} [fsImpl] injectable for tests
 */
function writeFileAtomicSync(filePath, content, fsImpl = fs) {
    const tmp = tmpPathFor(filePath);
    try {
        fsImpl.writeFileSync(tmp, content, { encoding: "utf-8" });
        fsImpl.renameSync(tmp, filePath);
    } catch (err) {
        try {
            fsImpl.unlinkSync(tmp);
        } catch {
            // Temp may never have been created; original error wins.
        }
        throw err;
    }
}

/**
 * @param {string} filePath
 * @param {string} content
 * @param {any} [fsImpl] injectable for tests (needs .promises)
 * @returns {Promise<void>}
 */
async function writeFileAtomic(filePath, content, fsImpl = fs) {
    const tmp = tmpPathFor(filePath);
    try {
        await fsImpl.promises.writeFile(tmp, content, { encoding: "utf-8" });
        await fsImpl.promises.rename(tmp, filePath);
    } catch (err) {
        try {
            await fsImpl.promises.unlink(tmp);
        } catch {
            // Temp may never have been created; original error wins.
        }
        throw err;
    }
}

module.exports = { writeFileAtomicSync, writeFileAtomic };
