"use strict";

// Atomic config writes: write to a temp file in the same directory,
// fdatasync it, then rename over the target. A crash/power loss
// mid-write leaves either the old file or the new one, never a
// truncated settings.json that loadSettings would have to discard
// wholesale. Same-directory temp keeps rename on one filesystem
// (atomic on POSIX; libuv uses MoveFileEx+REPLACE_EXISTING on
// Windows). fdatasync before rename (data + size metadata, cheaper
// than fsync and sufficient: the name metadata is the rename's own)
// plus a best-effort directory fsync after rename, so the new name
// itself survives power loss on POSIX. Directory fsync is skipped
// where unsupported (Windows cannot open a directory handle).
const fs = require("fs");
const path = require("path");

let tmpSeq = 0;

/** @param {string} filePath @returns {string} */
function tmpPathFor(filePath) {
    return `${filePath}.tmp-${process.pid}-${++tmpSeq}`;
}

/**
 * @param {string} filePath
 * @param {any} fsImpl
 */
function fsyncDirSync(filePath, fsImpl) {
    let fd;
    try {
        fd = fsImpl.openSync(path.dirname(filePath), "r");
        fsImpl.fsyncSync(fd);
    } catch {
        // Best effort only; the rename already happened.
    } finally {
        if (fd !== undefined) {
            try {
                fsImpl.closeSync(fd);
            } catch {
                // Nothing useful to do about a failed close here.
            }
        }
    }
}

/**
 * @param {string} filePath
 * @param {any} fsImpl needs .promises
 * @returns {Promise<void>}
 */
async function fsyncDir(filePath, fsImpl) {
    let handle;
    try {
        handle = await fsImpl.promises.open(path.dirname(filePath), "r");
        await handle.sync();
    } catch {
        // Best effort only; the rename already happened.
    } finally {
        if (handle) await handle.close().catch(() => {});
    }
}

/**
 * @param {string} filePath
 * @param {string | Buffer} content
 * @param {any} [fsImpl] injectable for tests
 */
function writeFileAtomicSync(filePath, content, fsImpl = fs) {
    const tmp = tmpPathFor(filePath);
    let fd;
    try {
        fd = fsImpl.openSync(tmp, "w");
        fsImpl.writeFileSync(fd, content, { encoding: "utf-8" });
        fsImpl.fdatasyncSync(fd);
        fsImpl.closeSync(fd);
        fd = undefined;
        fsImpl.renameSync(tmp, filePath);
    } catch (err) {
        if (fd !== undefined) {
            try {
                fsImpl.closeSync(fd);
            } catch {
                // Original error wins.
            }
        }
        try {
            fsImpl.unlinkSync(tmp);
        } catch {
            // Temp may never have been created; original error wins.
        }
        throw err;
    }
    fsyncDirSync(filePath, fsImpl);
}

/**
 * @param {string} filePath
 * @param {string | Buffer} content
 * @param {any} [fsImpl] injectable for tests (needs .promises)
 * @returns {Promise<void>}
 */
async function writeFileAtomic(filePath, content, fsImpl = fs) {
    const tmp = tmpPathFor(filePath);
    let handle;
    try {
        handle = await fsImpl.promises.open(tmp, "w");
        await handle.writeFile(content, { encoding: "utf-8" });
        await handle.datasync();
        await handle.close();
        handle = undefined;
        await fsImpl.promises.rename(tmp, filePath);
    } catch (err) {
        if (handle) await handle.close().catch(() => {});
        try {
            await fsImpl.promises.unlink(tmp);
        } catch {
            // Temp may never have been created; original error wins.
        }
        throw err;
    }
    await fsyncDir(filePath, fsImpl);
}

/**
 * Copy src over dest atomically (same temp+fdatasync+rename dance):
 * a crash mid-copy must not leave a truncated theme/keyboard file.
 * @param {string} src
 * @param {string} dest
 * @param {any} [fsImpl] injectable for tests
 */
function copyFileAtomicSync(src, dest, fsImpl = fs) {
    const tmp = tmpPathFor(dest);
    let fd;
    try {
        fsImpl.copyFileSync(src, tmp);
        fd = fsImpl.openSync(tmp, "r+");
        fsImpl.fdatasyncSync(fd);
        fsImpl.closeSync(fd);
        fd = undefined;
        fsImpl.renameSync(tmp, dest);
    } catch (err) {
        if (fd !== undefined) {
            try {
                fsImpl.closeSync(fd);
            } catch {
                // Original error wins.
            }
        }
        try {
            fsImpl.unlinkSync(tmp);
        } catch {
            // Temp may never have been created; original error wins.
        }
        throw err;
    }
    fsyncDirSync(dest, fsImpl);
}

/**
 * @param {string} src
 * @param {string} dest
 * @param {any} [fsImpl] injectable for tests (needs .promises)
 * @returns {Promise<void>}
 */
async function copyFileAtomic(src, dest, fsImpl = fs) {
    const tmp = tmpPathFor(dest);
    let handle;
    try {
        await fsImpl.promises.copyFile(src, tmp);
        handle = await fsImpl.promises.open(tmp, "r+");
        await handle.datasync();
        await handle.close();
        handle = undefined;
        await fsImpl.promises.rename(tmp, dest);
    } catch (err) {
        if (handle) await handle.close().catch(() => {});
        try {
            await fsImpl.promises.unlink(tmp);
        } catch {
            // Temp may never have been created; original error wins.
        }
        throw err;
    }
    await fsyncDir(dest, fsImpl);
}

module.exports = { writeFileAtomicSync, writeFileAtomic, copyFileAtomicSync, copyFileAtomic };
