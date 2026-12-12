// Fs namespace of the window.edex bridge: capability-checked
// directory listing/watching/read/write for the filesystem browser.

const fs = require("fs");
const path = require("path");
const mime = require("mime-types");
const { displayOnlyEntries } = require("../lib/fsCapabilities.js");

function registerFs(ctx) {
    const { ipc, handle, fsCaps, requireAbsolutePath, reject, confirmInMain, signale } = ctx;
    function refreshMountRoots() {
        if (process.platform === "win32") {
            const drives = [];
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
                .filter(Boolean)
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
    /** @type {import("fs").FSWatcher | null} */
    let fsWatcher = null;
    handle(ipc, "edex:fs:grantMount", async (e, dirPath) => {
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
    handle(ipc, "edex:fs:listDir", async (e, dirPath) => {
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
    handle(ipc, "edex:fs:watchDir", (e, dirPath) => {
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
        fsWatcher = fs.watch(resolved, (eventType, filename) => {
            if (ctx.win && !ctx.win.isDestroyed()) {
                ctx.win.webContents.send(
                    "edex:fs:changed",
                    eventType,
                    filename ? String(filename).slice(0, 512) : null
                );
            }
        });
        // A watched directory being deleted/renamed emits 'error' on the
        // watcher; without a listener that crashes main. Notify the
        // renderer (it re-lists on the next tick) and drop the watcher.
        fsWatcher.on("error", (err) => {
            signale.warn(`Filesystem watcher error: ${err.message}`);
            if (fsWatcher) {
                try {
                    fsWatcher.close();
                } catch {
                    // Already closed.
                }
                fsWatcher = null;
            }
            if (ctx.win && !ctx.win.isDestroyed()) ctx.win.webContents.send("edex:fs:changed", "rename", null);
        });
        return true;
    });
    handle(ipc, "edex:fs:unwatch", () => {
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
    handle(ipc, "edex:fs:exists", async (e, targetPath) => {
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
    async function readCappedFile(resolved, maxBytes, encoding) {
        const stat = await fs.promises.stat(resolved);
        if (!stat.isFile()) reject("readFile denied: not a regular file");
        if (stat.size > maxBytes) reject(`readFile denied: file is larger than ${maxBytes} bytes`);
        return encoding ? fs.promises.readFile(resolved, encoding) : fs.promises.readFile(resolved);
    }
    handle(ipc, "edex:fs:readFile", async (e, targetPath, encoding) => {
        const resolved = requireAbsolutePath(targetPath, "readFile path");
        const enc = encoding === undefined ? "utf-8" : encoding;
        if (enc !== "utf-8" && enc !== "ascii" && enc !== "latin1")
            reject("readFile encoding must be utf-8, ascii or latin1");
        if (!fsCaps.canRead(resolved)) reject("readFile denied: file was not listed in the file browser");
        const data = await readCappedFile(resolved, MAX_TEXT_FILE_BYTES, enc);
        fsCaps.recordRead(resolved);
        return data;
    });
    handle(ipc, "edex:fs:readFileBytes", async (e, targetPath) => {
        const resolved = requireAbsolutePath(targetPath, "readFileBytes path");
        if (!fsCaps.canRead(resolved)) reject("readFileBytes denied: file was not listed in the file browser");
        return readCappedFile(resolved, MAX_BINARY_FILE_BYTES, null);
    });
    handle(ipc, "edex:fs:writeFile", async (e, targetPath, content) => {
        const resolved = requireAbsolutePath(targetPath, "writeFile path");
        if (typeof content !== "string") reject("writeFile content must be a string");
        if (Buffer.byteLength(content, "utf-8") > MAX_TEXT_FILE_BYTES) {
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
        // Write through an opened handle pinned to the recorded
        // inode: a path swap after open cannot redirect the
        // write, and a swap before open fails the identity check.
        let handle;
        let recreated = false;
        try {
            handle = await fs.promises.open(resolved, "r+");
        } catch (err) {
            if (/** @type {NodeJS.ErrnoException} */ (err).code !== "ENOENT") throw err;
            // Editor save-after-delete: recreate exclusively, and
            // only while canWrite still allows it (parent inside a
            // granted root). "wx" fails if something reappeared.
            if (!fsCaps.canWrite(resolved)) {
                reject("writeFile denied: file changed since it was opened in the editor");
            }
            handle = await fs.promises.open(resolved, "wx");
            recreated = true;
        }
        try {
            if (!recreated && !fsCaps.matchesRecordedIdentity(resolved, await handle.stat())) {
                reject("writeFile denied: file changed since it was opened in the editor");
            }
            await handle.truncate(0);
            await handle.writeFile(content, "utf-8");
        } finally {
            await handle.close();
        }
        // Refresh the pinned identity: a recreated file has a new
        // inode, and the next save must match the file just saved.
        fsCaps.recordRead(resolved);
        return true;
    });
    handle(ipc, "edex:fs:getParentDir", (e, targetPath) =>
        path.dirname(requireAbsolutePath(targetPath, "getParentDir path"))
    );
    handle(ipc, "edex:fs:resolvePath", (e, base, ...parts) => {
        requireAbsolutePath(base, "resolvePath base");
        if (parts.length > 16) reject("resolvePath accepts at most 16 parts");
        for (const part of parts) {
            if (typeof part !== "string" || part.length > 4096) {
                reject("resolvePath parts must be strings of at most 4096 characters");
            }
        }
        return path.resolve(base, ...parts);
    });
    handle(ipc, "edex:fs:lookupMime", (e, ext) => {
        if (typeof ext !== "string" || ext.length > 64)
            reject("lookupMime ext must be a string of at most 64 characters");
        return mime.lookup(ext) || false;
    });
    handle(ipc, "edex:fs:getMimeCharset", (e, type) => {
        if (typeof type !== "string" || type.length > 128)
            reject("getMimeCharset type must be a string of at most 128 characters");
        return mime.charset(type) || false;
    });
}

module.exports = { registerFs };
