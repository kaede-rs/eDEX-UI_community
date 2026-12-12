// Filesystem bridge capabilities: main grants access only to roots
// and entries the user actually opened. Phase 11a narrowed this:
// seed roots are the terminal cwd + userData only (not the whole
// home), mount roots grant nothing until the user picks that mount
// in the disk view (grantMount), ancestor listings are display-only
// (their entries are never recorded, so listing / cannot chain into
// /etc), and sensitive credential directories are denied outright
// even inside a granted root. The terminal itself is unaffected —
// this only bounds what renderer script can reach via the bridge.
const nodeFs = require("fs");
const nodePath = require("path");

// Directory names that hold credentials. Any path containing one of
// these segments is denied for list/read/write/open via the bridge.
const SENSITIVE_SEGMENTS = new Set([
    ".ssh",
    ".gnupg",
    ".aws",
    ".azure",
    ".password-store",
    "keyrings",
    ".kube",
    ".docker",
]);
// Credential files denied by basename wherever they appear.
const SENSITIVE_FILES = new Set([
    ".netrc",
    ".git-credentials",
    "credentials",
    "id_rsa",
    "id_dsa",
    "id_ecdsa",
    "id_ed25519",
]);

class FsCapabilities {
    constructor({ fsImpl = nodeFs, pathImpl = nodePath, seedRoots = [], mountRoots = [] } = {}) {
        this.fs = fsImpl;
        this.path = pathImpl;
        this.seedRoots = new Set();
        this.browsedDirs = new Set();
        // Known mount points only — NOT grants. A mount becomes a
        // root via grantMount() when the user picks it in disk view.
        this.knownMounts = new Set(mountRoots.map((root) => this._normalize(root)));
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

    // Sensitive check runs on both the named path and its realpath,
    // so a symlink into ~/.ssh is denied too.
    isSensitive(p) {
        for (const candidate of [this._normalize(p), this._real(p)]) {
            const segments = candidate.split(this.path.sep).filter(Boolean);
            if (segments.some((segment) => SENSITIVE_SEGMENTS.has(segment))) return true;
            if (SENSITIVE_FILES.has(segments[segments.length - 1])) return true;
        }
        return false;
    }

    grantRoot(dir) {
        if (typeof dir === "string" && this.path.isAbsolute(dir) && !this.isSensitive(dir)) {
            this.seedRoots.add(this._real(dir));
        }
    }

    grantFile(file) {
        if (typeof file === "string" && this.path.isAbsolute(file)) {
            this.grantedFiles.add(this._normalize(file));
        }
    }

    setMountRoots(roots) {
        this.knownMounts = new Set(roots.map((root) => this._normalize(root)));
    }

    isKnownMount(dir) {
        return this.knownMounts.has(this._normalize(dir)) || this.knownMounts.has(this._real(dir));
    }

    // The user picked this mount in the disk view: grant exactly
    // that mount root (not every mount, and not / unless / itself
    // was the picked mount).
    grantMount(dir) {
        if (!this.isKnownMount(dir) || this.isSensitive(dir)) return false;
        this.browsedDirs.add(this._real(dir));
        return true;
    }

    // May the renderer list/watch this directory? Returns
    // { ok, grant } — grant means a successful listing makes the dir
    // a browsed root and records its entries; ancestor listings are
    // display-only (grant=false, entries never recorded).
    canList(dir) {
        if (this.isSensitive(dir)) return { ok: false, grant: false };
        const normalized = this._normalize(dir);
        const real = this._real(dir);
        const entry = this.listedEntries.get(normalized);
        if (entry && entry.isDirectory) return { ok: true, grant: true };
        for (const root of this._roots()) {
            if (this._isWithin(real, root)) return { ok: true, grant: true };
        }
        for (const root of this._roots()) {
            if (this._isWithin(root, real)) return { ok: true, grant: false };
        }
        return { ok: false, grant: false };
    }

    recordListing(dir, entries, grant) {
        // Display-only (ancestor) listings record nothing: their
        // entries must not become capabilities, or listing / would
        // chain into listing/reading /etc/passwd (Phase 11a).
        if (!grant) return;
        this.browsedDirs.add(this._real(dir));
        for (const entry of entries) {
            if (!entry || typeof entry.path !== "string") continue;
            if (this.isSensitive(entry.path)) continue;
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
        if (this.isSensitive(file)) return false;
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
        if (this.isSensitive(file)) return false;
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

    // Dotfiles and config paths are persistence targets (.bashrc,
    // ~/.config/...): main asks the user to confirm before the
    // bridge writes them, even after an editor read.
    requiresWriteConfirmation(file) {
        const segments = this._normalize(file).split(this.path.sep).filter(Boolean);
        const base = segments[segments.length - 1] || "";
        return base.startsWith(".") || segments.includes(".config");
    }

    canOpen(target) {
        const normalized = this._normalize(target);
        if (this.grantedFiles.has(normalized)) return true;
        if (this.isSensitive(target)) return false;
        if (this.listedEntries.has(normalized)) return true;
        const real = this._real(target);
        return this._roots().some((root) => real === root);
    }

    canExists(target) {
        const normalized = this._normalize(target);
        if (this.grantedFiles.has(normalized) || this.listedEntries.has(normalized)) return true;
        if (this.isKnownMount(target)) return true;
        return this.canList(target).ok;
    }
}

module.exports = { FsCapabilities };
