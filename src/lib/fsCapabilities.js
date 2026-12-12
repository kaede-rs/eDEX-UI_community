// Filesystem bridge capabilities (Phase 10a).
//
// Before this, any absolute path the renderer named could be listed,
// read, or — once it had named a directory to list — written under.
// That made the write restriction meaningless: the renderer chose the
// root. Now main tracks what the user has actually opened:
//
//   - seed roots: home, userData, the configured cwd, and directories
//     the terminal itself cd'd into (observed by main, not claimed by
//     the renderer);
//   - browsed dirs: directories reached by listing a seed/browsed dir
//     and opening one of its entries (or a mount root from the disk
//     view);
//   - listed entries: the exact files/dirs a listing returned — reads
//     and opens are limited to these (plus explicitly granted config
//     files), so a path the UI never displayed cannot be read;
//   - read files: exact files read as text through the bridge — the
//     only paths writeFile may write (the editor's save), verified by
//     realpath so a symlink swapped after the read cannot redirect
//     the write.
//
// Ancestors of a granted root may be *listed* (the file browser's
// "go up" needs it) but listing an ancestor does not grant it as a
// root. All checks resolve symlinks with realpath first, so a symlink
// inside a granted dir pointing outside does not silently widen read
// access beyond the exact entry the user saw.
const nodeFs = require("fs");
const nodePath = require("path");

class FsCapabilities {
    constructor({ fsImpl = nodeFs, pathImpl = nodePath, seedRoots = [], mountRoots = [] } = {}) {
        this.fs = fsImpl;
        this.path = pathImpl;
        this.seedRoots = new Set();
        this.browsedDirs = new Set();
        this.mountRoots = new Set(mountRoots.map((root) => this._normalize(root)));
        this.listedEntries = new Map(); // normalized path -> { realPath, isDirectory, isFile }
        this.grantedFiles = new Set(); // normalized paths (settings.json, shortcuts.json)
        this.readFiles = new Map(); // normalized path -> realPath at read time
        for (const root of seedRoots) this.grantRoot(root);
    }

    _normalize(p) {
        return this.path.resolve(p);
    }

    _real(p) {
        try {
            return this.fs.realpathSync(p);
        } catch {
            return this._normalize(p);
        }
    }

    _isWithin(child, parent) {
        const rel = this.path.relative(parent, child);
        return rel === "" || (rel !== ".." && !rel.startsWith(`..${this.path.sep}`) && !this.path.isAbsolute(rel));
    }

    _roots() {
        return [...this.seedRoots, ...this.browsedDirs];
    }

    grantRoot(dir) {
        if (typeof dir === "string" && this.path.isAbsolute(dir)) {
            this.seedRoots.add(this._real(dir));
        }
    }

    grantFile(file) {
        if (typeof file === "string" && this.path.isAbsolute(file)) {
            this.grantedFiles.add(this._normalize(file));
        }
    }

    setMountRoots(roots) {
        this.mountRoots = new Set(roots.map((root) => this._normalize(root)));
    }

    // May the renderer list/watch this directory? Returns
    // { ok, grant } — grant means a successful listing makes the dir a
    // browsed root; ancestor listings are allowed but never granted.
    canList(dir) {
        const normalized = this._normalize(dir);
        const real = this._real(dir);
        const entry = this.listedEntries.get(normalized);
        if (entry && entry.isDirectory) return { ok: true, grant: true };
        if (this.mountRoots.has(normalized) || this.mountRoots.has(real)) return { ok: true, grant: true };
        for (const root of this._roots()) {
            if (this._isWithin(real, root)) return { ok: true, grant: true };
        }
        for (const root of this._roots()) {
            if (this._isWithin(root, real)) return { ok: true, grant: false };
        }
        return { ok: false, grant: false };
    }

    recordListing(dir, entries, grant) {
        if (grant) this.browsedDirs.add(this._real(dir));
        for (const entry of entries) {
            if (!entry || typeof entry.path !== "string") continue;
            this.listedEntries.set(this._normalize(entry.path), {
                realPath: this._real(entry.path),
                isDirectory: !!entry.isDirectory || !!entry.targetIsDirectory,
                isFile: !!entry.isFile,
            });
        }
    }

    canRead(file) {
        const normalized = this._normalize(file);
        if (this.grantedFiles.has(normalized)) return true;
        const entry = this.listedEntries.get(normalized);
        if (!entry || !entry.isFile) return false;
        // The entry must still resolve to what the listing saw; a
        // swapped symlink target is a different file than displayed.
        return this._real(file) === entry.realPath;
    }

    recordRead(file) {
        this.readFiles.set(this._normalize(file), this._real(file));
    }

    canWrite(file) {
        const normalized = this._normalize(file);
        const recordedReal = this.readFiles.get(normalized);
        if (recordedReal === undefined) return false;
        // If the file still exists it must resolve to the same target
        // that was read; recreating a deleted file at the same path is
        // the editor's normal save-after-delete case.
        try {
            return this.fs.realpathSync(file) === recordedReal;
        } catch {
            return true;
        }
    }

    canOpen(target) {
        const normalized = this._normalize(target);
        if (this.grantedFiles.has(normalized)) return true;
        if (this.listedEntries.has(normalized)) return true;
        const real = this._real(target);
        return this._roots().some((root) => real === root);
    }

    canExists(target) {
        const normalized = this._normalize(target);
        if (this.grantedFiles.has(normalized) || this.listedEntries.has(normalized)) return true;
        if (this.mountRoots.has(normalized)) return true;
        return this.canList(target).ok;
    }
}

module.exports = { FsCapabilities };
