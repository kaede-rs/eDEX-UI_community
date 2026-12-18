// Fs namespace of the window.edex bridge: capability-checked
// directory listing/watching/read/write for the filesystem browser.

import * as fs from "node:fs";
import type { FSWatcher } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { lookup as mimeLookup, charset as mimeCharset } from "mime-types";
import { displayOnlyEntries } from "../lib/fsCapabilities.js";
import { invoke } from "./context.js";
import type { BridgeContext } from "./context.js";
import { registerFileBytes, registerMediaFile } from "../main/fileBytesServer.js";

// Editor save helpers. The normal save is temp-file + fdatasync +
// rename in the same directory, so a crash mid-save leaves the old
// file or the new one, never a truncated mix. Rename replaces the
// inode, though, which would break hardlink aliases, replace a
// symlink with a regular file, and change the owner of a file owned
// by someone else; those cases (and a directory that is not
// writable while the file is) keep the identity-pinned handle
// write + fdatasync, accepting that a crash during that write can
// leave partial content. ACLs/xattrs are not carried across the
// rename; the mode bits are.

// Write content to a fresh temp file beside targetPath; mode is
// the permission bits to apply before rename. Returns temp path.
async function writeSaveTemp(targetPath: string, content: string, mode?: number): Promise<string> {
    const dir = path.dirname(targetPath);
    const tmp = path.join(
        dir,
        `.${path.basename(targetPath)}.edex-tmp-${process.pid}-${crypto.randomBytes(6).toString("hex")}`
    );
    const handle = await fs.promises.open(tmp, "wx");
    try {
        await handle.writeFile(content, "utf-8");
        if (mode !== undefined) await handle.chmod(mode);
        await handle.datasync();
    } catch (err) {
        await handle.close().catch(() => {});
        await fs.promises.unlink(tmp).catch(() => {});
        throw err;
    }
    await handle.close();
    return tmp;
}

async function fsyncParentDir(filePath: string): Promise<void> {
    let handle: FileHandle | undefined;
    try {
        handle = await fs.promises.open(path.dirname(filePath), "r");
        await handle.sync();
    } catch {
        // Best effort (unsupported on Windows); rename already done.
    } finally {
        if (handle) await handle.close().catch(() => {});
    }
}

async function writeThroughHandle(handle: FileHandle, content: string): Promise<void> {
    await handle.truncate(0);
    await handle.writeFile(content, "utf-8");
    await handle.datasync();
}

export function registerFsBridge(ctx: BridgeContext): void {
    const { fsCaps, requireAbsolutePath, reject, confirmInMain, log: signale } = ctx;
    function refreshMountRoots() {
        if (process.platform === "win32") {
            const drives: string[] = [];
            for (let i = 65; i <= 90; i++) {
                const drive = `${String.fromCharCode(i)}:\\`;
                if (fs.existsSync(drive)) drives.push(drive);
            }
            fsCaps.setMountRoots(drives);
            return;
        }
        try {
            const mounts = fs
                .readFileSync("/proc/mounts", "utf-8")
                .split("\n")
                .map((line) => line.split(" ")[1])
                .filter((mount): mount is string => Boolean(mount))
                .map((mount) => mount.replace(/\\040/g, " ").replace(/\\011/g, "\t"));
            fsCaps.setMountRoots(mounts);
        } catch {
            fsCaps.setMountRoots(["/"]);
        }
    }
    refreshMountRoots();
    // fs: directory listing / watching / read / write for the filesystem
    // browser, capability-checked in main (lib/fsCapabilities.js).
    // Reads/opens are limited to entries a listing displayed (or granted
    // config files); writes only to the exact file previously read as
    // text (the editor save). Size caps keep a huge file from freezing
    // the renderer or main.
    const MAX_LIST_ENTRIES = 20000;
    const MAX_TEXT_FILE_BYTES = 10 * 1024 * 1024;
    const MAX_BINARY_FILE_BYTES = 256 * 1024 * 1024;
    let fsWatcher: FSWatcher | null = null;
    invoke("fs", "grantMount", async (dirPath) => {
        const resolved = requireAbsolutePath(dirPath, "grantMount dirPath");
        refreshMountRoots();
        // the bridge call carries no proof of a disk-view
        // click, so granting a mount not already covered by a root
        // ("/" included) needs the main-side dialog. Disk-view browsing
        // still works: pick mount -> Allow -> listing is granted.
        const verdict = fsCaps.mountGrantVerdict(resolved);
        if (!verdict.known) {
            reject("grantMount denied: not a known mount root");
        }
        if (
            verdict.needsConfirmation &&
            !(await confirmInMain(
                "Allow browsing this mount?",
                `The UI requested filesystem access to ${resolved}. Entries you open there become readable in the file browser.`
            ))
        ) {
            reject("grantMount cancelled by user");
        }
        if (!fsCaps.grantMount(resolved, true)) {
            reject("grantMount denied: not a known mount root");
        }
        return true;
    });
    invoke("fs", "listDir", async (dirPath) => {
        const resolved = requireAbsolutePath(dirPath, "listDir dirPath");
        refreshMountRoots();
        const verdict = fsCaps.canList(resolved);
        if (!verdict.ok) reject("listDir denied: directory was not opened in the file browser");
        const entries = await fs.promises.readdir(resolved, { withFileTypes: true });
        if (entries.length > MAX_LIST_ENTRIES) {
            reject(`listDir denied: directory has more than ${MAX_LIST_ENTRIES} entries`);
        }
        const out = await Promise.all(
            entries.map(async (entry) => {
                const full = path.join(resolved, entry.name);
                let lstat;
                try {
                    lstat = await fs.promises.lstat(full);
                } catch {
                    return { name: entry.name, path: full, lstatFailed: true };
                }
                let targetIsDirectory = false;
                let targetIsFile = false;
                if (entry.isSymbolicLink()) {
                    try {
                        const targetStat = await fs.promises.stat(full);
                        targetIsDirectory = targetStat.isDirectory();
                        targetIsFile = targetStat.isFile();
                    } catch {
                        // Dangling symlink: keep lstat facts only.
                    }
                }
                return {
                    name: entry.name,
                    path: full,
                    isDirectory: entry.isDirectory(),
                    isFile: entry.isFile() || targetIsFile,
                    isSymbolicLink: entry.isSymbolicLink(),
                    targetIsDirectory,
                    size: lstat.size,
                    mtimeMs: lstat.mtimeMs,
                };
            })
        );
        fsCaps.recordListing(resolved, out, verdict.grant);
        // Ancestor (display-only) listings leak no sizes/mtimes.
        return verdict.grant ? out : displayOnlyEntries(out);
    });
    invoke("fs", "watchDir", (dirPath) => {
        const resolved = requireAbsolutePath(dirPath, "watchDir dirPath");
        if (!fsCaps.canWatch(resolved)) reject("watchDir denied: directory was not opened in the file browser");
        if (fsWatcher) {
            try {
                fsWatcher.close();
            } catch {
                // Already closed.
            }
            fsWatcher = null;
        }
        const watcher = fs.watch(resolved, (eventType, filename) => {
            ctx.pushToRenderer("edex:fs:changed", eventType, filename ? String(filename).slice(0, 512) : null);
        });
        fsWatcher = watcher;
        // A watched directory being deleted/renamed emits 'error' on the
        // watcher; without a listener that crashes main. Notify the
        // renderer (it re-lists on the next tick) and drop the watcher.
        // Capture this instance: an error from a just-replaced
        // watcher must not close its replacement.
        watcher.on("error", (err) => {
            signale.warn(`Filesystem watcher error: ${err.message}`);
            try {
                watcher.close();
            } catch {
                // Already closed.
            }
            if (fsWatcher === watcher) {
                fsWatcher = null;
                ctx.pushToRenderer("edex:fs:changed", "rename", null);
            }
        });
        return true;
    });
    invoke("fs", "unwatch", () => {
        if (fsWatcher) {
            try {
                fsWatcher.close();
            } catch {
                // Already closed.
            }
            fsWatcher = null;
        }
        return true;
    });
    invoke("fs", "exists", async (targetPath) => {
        const resolved = requireAbsolutePath(targetPath, "exists path");
        refreshMountRoots();
        if (!fsCaps.canExists(resolved)) return false;
        try {
            await fs.promises.access(resolved);
            return true;
        } catch {
            return false;
        }
    });
    async function readCappedFile(
        resolved: string,
        maxBytes: number,
        encoding: "utf-8" | "ascii" | "latin1" | null
    ): Promise<string | Buffer> {
        // Stat and read through one handle: a path swap between a
        // separate stat and readFile could serve a different file
        // than the one that was size-checked.
        const handle = await fs.promises.open(resolved, "r");
        try {
            const stat = await handle.stat();
            if (!stat.isFile()) reject("readFile denied: not a regular file");
            if (stat.size > maxBytes) reject(`readFile denied: file is larger than ${maxBytes} bytes`);
            return encoding ? await handle.readFile({ encoding }) : await handle.readFile();
        } finally {
            await handle.close();
        }
    }
    invoke("fs", "readFile", async (targetPath, encoding) => {
        const resolved = requireAbsolutePath(targetPath, "readFile path");
        const enc = encoding === undefined ? "utf-8" : encoding;
        if (enc !== "utf-8" && enc !== "ascii" && enc !== "latin1")
            reject("readFile encoding must be utf-8, ascii or latin1");
        if (!fsCaps.canRead(resolved)) reject("readFile denied: file was not listed in the file browser");
        const data = await readCappedFile(resolved, MAX_TEXT_FILE_BYTES, enc as "utf-8" | "ascii" | "latin1");
        fsCaps.recordRead(resolved);
        return data;
    });
    // RPC is JSON-only, so bytes travel over the loopback side
    // channel (main/fileBytesServer): validate capability + cap
    // here, return an opaque single-use URL marker, and the
    // renderer adapter fetches it into a Uint8Array. The file is
    // stat-checked through a handle, never read into main memory.
    invoke("fs", "readFileBytes", async (targetPath) => {
        const resolved = requireAbsolutePath(targetPath, "readFileBytes path");
        if (!fsCaps.canRead(resolved)) reject("readFileBytes denied: file was not listed in the file browser");
        const handle = await fs.promises.open(resolved, "r");
        try {
            const stat = await handle.stat();
            if (!stat.isFile()) reject("readFile denied: not a regular file");
            if (stat.size > MAX_BINARY_FILE_BYTES) {
                reject(`readFile denied: file is larger than ${MAX_BINARY_FILE_BYTES} bytes`);
            }
            return registerFileBytes(resolved, stat.size, MAX_BINARY_FILE_BYTES, { dev: stat.dev, ino: stat.ino });
        } finally {
            await handle.close();
        }
    });
    // Media preview src: views:// cannot load an absolute fs
    // path, so register the file on the loopback side channel
    // (multi-fetch + Range for audio/video seeking). Same
    // capability check as readFileBytes; content type restricted
    // to image/audio/video so this cannot become a general
    // file-serving oracle. No size cap: the old file:// src had
    // none and video files routinely exceed the bytes cap;
    // serving is streamed from disk, never buffered in main.
    invoke("fs", "mediaUrl", async (targetPath) => {
        const resolved = requireAbsolutePath(targetPath, "mediaUrl path");
        if (!fsCaps.canRead(resolved)) reject("mediaUrl denied: file was not listed in the file browser");
        const contentType = mimeLookup(path.extname(resolved));
        if (!contentType || !/^(image|audio|video)\//.test(contentType)) {
            reject("mediaUrl denied: not an image, audio or video file");
        }
        const stat = await fs.promises.stat(resolved).catch(() => null);
        if (!stat || !stat.isFile()) reject("mediaUrl denied: not a regular file");
        return registerMediaFile(resolved, contentType as string, { dev: stat!.dev, ino: stat!.ino });
    });
    invoke("fs", "writeFile", async (targetPath, content) => {
        const resolved = requireAbsolutePath(targetPath, "writeFile path");
        if (typeof content !== "string") reject("writeFile content must be a string");
        if (Buffer.byteLength(content as string, "utf-8") > MAX_TEXT_FILE_BYTES) {
            reject(`writeFile denied: content is larger than ${MAX_TEXT_FILE_BYTES} bytes`);
        }
        if (!fsCaps.canWrite(resolved)) {
            reject("writeFile denied: only a file previously opened in the editor can be saved");
        }
        if (
            fsCaps.requiresWriteConfirmation(resolved) &&
            !(await confirmInMain("Allow writing this config file?", resolved))
        ) {
            reject("writeFile cancelled by user");
        }
        // Re-validate immediately before writing: the confirmation
        // dialog (or any await above) is a window where the path
        // could be swapped for a different file.
        if (!fsCaps.canWrite(resolved)) {
            reject("writeFile denied: file changed since it was opened in the editor");
        }
        // The opened handle pins the recorded inode: a path swap
        // after open cannot redirect a handle write, and a swap
        // before open fails the identity check. The atomic-rename
        // path re-checks identity immediately before renaming, so
        // only a swap inside that final check->rename window could
        // be clobbered (unavoidable without renameat2); the handle
        // path is kept wherever rename would change semantics.
        const lstat = await fs.promises.lstat(resolved).catch((err) => {
            if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
            throw err;
        });
        if (lstat === null) {
            // Editor save-after-delete: recreate only while
            // canWrite still allows it (parent inside a granted
            // root). Temp + link() appears atomically and fails
            // with EEXIST if something reappeared, where rename
            // would clobber it; filesystems without hardlinks fall
            // back to an exclusive create.
            if (!fsCaps.canWrite(resolved)) {
                reject("writeFile denied: file changed since it was opened in the editor");
            }
            let tmp: string | null = null;
            try {
                tmp = await writeSaveTemp(resolved, content as string);
                await fs.promises.link(tmp, resolved);
                await fsyncParentDir(resolved);
            } catch (err) {
                const code = (err as NodeJS.ErrnoException).code;
                if (code === "EEXIST") {
                    reject("writeFile denied: file changed since it was opened in the editor");
                }
                if (code !== "EPERM" && code !== "EXDEV" && code !== "EOPNOTSUPP" && code !== "ENOTSUP") throw err;
                // Exclusive create: fails rather than following a
                // swapped-in path, so the lstat race cannot redirect
                // the write.
                // codeql[js/file-system-race]
                const handle = await fs.promises.open(resolved, "wx");
                try {
                    await writeThroughHandle(handle, content as string);
                } finally {
                    await handle.close();
                }
            } finally {
                if (tmp) await fs.promises.unlink(tmp).catch(() => {});
            }
        } else {
            // The handle's identity is checked against the recorded
            // inode immediately after open; a swap before open fails
            // that check, a swap after cannot redirect handle writes.
            // codeql[js/file-system-race]
            const handle = await fs.promises.open(resolved, "r+");
            try {
                const stat = await handle.stat();
                if (!fsCaps.matchesRecordedIdentity(resolved, stat)) {
                    reject("writeFile denied: file changed since it was opened in the editor");
                }
                const preserveInode =
                    lstat.isSymbolicLink() ||
                    stat.nlink > 1 ||
                    (typeof process.getuid === "function" && stat.uid !== process.getuid());
                if (preserveInode) {
                    await writeThroughHandle(handle, content as string);
                } else {
                    let tmp: string | null = null;
                    try {
                        tmp = await writeSaveTemp(resolved, content as string, stat.mode & 0o777);
                    } catch (err) {
                        const code = (err as NodeJS.ErrnoException).code;
                        // Directory not writable but the file is:
                        // rename is impossible, the pinned handle
                        // write is the only save that can succeed.
                        // Other failures (ENOSPC etc.) must not fall
                        // back: truncating first would lose the old
                        // content for a write that may not fit.
                        if (code !== "EACCES" && code !== "EPERM" && code !== "EROFS") throw err;
                        await writeThroughHandle(handle, content as string);
                    }
                    if (tmp) {
                        try {
                            // Identity re-check at the rename
                            // moment: a swap since the temp write
                            // began must not be clobbered.
                            const current = await fs.promises.stat(resolved).catch(() => null);
                            if (
                                !current ||
                                !fsCaps.canWrite(resolved) ||
                                !fsCaps.matchesRecordedIdentity(resolved, current)
                            ) {
                                reject("writeFile denied: file changed since it was opened in the editor");
                            }
                            await fs.promises.rename(tmp, resolved);
                            tmp = null;
                            await fsyncParentDir(resolved);
                        } finally {
                            if (tmp) await fs.promises.unlink(tmp).catch(() => {});
                        }
                    }
                }
            } finally {
                await handle.close();
            }
        }
        // Refresh the pinned identity: rename/recreate produced a
        // new inode, and the next save must match the file just
        // saved.
        fsCaps.recordRead(resolved);
        return true;
    });
    invoke("fs", "getParentDir", (targetPath) => path.dirname(requireAbsolutePath(targetPath, "getParentDir path")));
    invoke("fs", "resolvePath", (base, ...parts) => {
        const resolvedBase = requireAbsolutePath(base, "resolvePath base");
        if (parts.length > 16) reject("resolvePath accepts at most 16 parts");
        for (const part of parts) {
            if (typeof part !== "string" || part.length > 4096) {
                reject("resolvePath parts must be strings of at most 4096 characters");
            }
        }
        return path.resolve(resolvedBase, ...(parts as string[]));
    });
    invoke("fs", "lookupMime", (ext) => {
        if (typeof ext !== "string" || ext.length > 64)
            reject("lookupMime ext must be a string of at most 64 characters");
        return mimeLookup(ext as string) || false;
    });
    invoke("fs", "getMimeCharset", (type) => {
        if (typeof type !== "string" || type.length > 128)
            reject("getMimeCharset type must be a string of at most 128 characters");
        return mimeCharset(type as string) || false;
    });
}

export const registerFs = registerFsBridge;
