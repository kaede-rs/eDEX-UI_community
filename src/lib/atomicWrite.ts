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
import * as fs from "node:fs";
import type { FileHandle } from "node:fs/promises";
import * as path from "node:path";

// Injection points: only the fs surface used here, so tests can
// pass a counting/failing subset instead of the whole module.
export interface AtomicWriteFsSync {
    openSync: typeof fs.openSync;
    writeFileSync: typeof fs.writeFileSync;
    fdatasyncSync: typeof fs.fdatasyncSync;
    fsyncSync: typeof fs.fsyncSync;
    closeSync: typeof fs.closeSync;
    renameSync: typeof fs.renameSync;
    unlinkSync: typeof fs.unlinkSync;
    copyFileSync: typeof fs.copyFileSync;
}

export interface AtomicWriteFs {
    promises: Pick<typeof fs.promises, "open" | "rename" | "unlink" | "copyFile">;
}

let tmpSeq = 0;

function tmpPathFor(filePath: string): string {
    return `${filePath}.tmp-${process.pid}-${++tmpSeq}`;
}

function fsyncDirSync(filePath: string, fsImpl: AtomicWriteFsSync): void {
    let fd: number | undefined;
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

async function fsyncDir(filePath: string, fsImpl: AtomicWriteFs): Promise<void> {
    let handle: FileHandle | undefined;
    try {
        handle = await fsImpl.promises.open(path.dirname(filePath), "r");
        await handle.sync();
    } catch {
        // Best effort only; the rename already happened.
    } finally {
        if (handle) await handle.close().catch(() => {});
    }
}

export function writeFileAtomicSync(filePath: string, content: string | Buffer, fsImpl: AtomicWriteFsSync = fs): void {
    const tmp = tmpPathFor(filePath);
    let fd: number | undefined;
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

export async function writeFileAtomic(
    filePath: string,
    content: string | Buffer,
    fsImpl: AtomicWriteFs = fs
): Promise<void> {
    const tmp = tmpPathFor(filePath);
    let handle: FileHandle | undefined;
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

// Copy src over dest atomically (same temp+fdatasync+rename dance):
// a crash mid-copy must not leave a truncated theme/keyboard file.
export function copyFileAtomicSync(src: string, dest: string, fsImpl: AtomicWriteFsSync = fs): void {
    const tmp = tmpPathFor(dest);
    let fd: number | undefined;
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

export async function copyFileAtomic(src: string, dest: string, fsImpl: AtomicWriteFs = fs): Promise<void> {
    const tmp = tmpPathFor(dest);
    let handle: FileHandle | undefined;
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
