// Filesystem bridge capabilities: main grants access only to roots
// and entries the user actually opened. Narrowed so
// seed roots are the terminal cwd + userData only (not the whole
// home), mount roots grant nothing until the user picks that mount
// in the disk view (grantMount), ancestor listings are display-only
// (their entries are never recorded, so listing / cannot chain into
// /etc), and sensitive credential directories are denied outright
// even inside a granted root. The terminal itself is unaffected —
// this only bounds what renderer script can reach via the bridge.
//
// Hardening:
// - grantMount requires a main-side confirmation (the handler shows
//   the dialog; grantMount(dir) without `confirmed` refuses any
//   mount not already covered by a root), so renderer script cannot
//   silently grant "/" and chain list/read/write from there.
// - settings.json / shortcuts.json are protected files: never
//   readable/writable through the FS bridge on any platform (the
//   renderer uses getSettings/getShortcuts and saveSettings, whose
//   shell/env changes prompt). Opening them in an external editor
//   (canOpen, exact path only) stays allowed.
// - Symlink entries whose target resolves outside every granted
//   root are not recorded, so listing a directory cannot chain
//   through a symlink into the rest of the disk. Browsing a
//   symlinked dir inside the roots (e.g. ~/docs -> ~/Documents)
//   keeps working; escaping needs a terminal `cd` (cwd grant) or a
//   confirmed mount grant, both user actions.
// - Sensitive matching is case-insensitive and covers credential
//   files (.npmrc, .env*, *.pem, *.key, ...) and browser/tool
//   profile dirs (.mozilla, .config/gh, .config/google-chrome...).
//
// Later hardening:
// - Seed roots are the userData themes/keyboards/fonts subdirs
//   only, not userData itself; writes under those dirs require a
//   main confirmation (protectedDirs) on every platform, and
//   lastWindowState.json/versions_log.json are sealed files
//   (no bridge read/write/open at all).
// - cwd grants are capped (current + 4 recent); older cwd roots
//   are revoked unless the dir was browsed or is a confirmed
//   mount. Exempt seed roots are never revoked.
// - recordRead pins the file identity (dev+ino); canWrite and
//   the bridge write re-check it, so swapping the path (rename,
//   symlink retarget) between read and save is denied. A
//   pre-existing hardlink inside a root pointing at an outside
//   inode is out of model: placing it already required write
//   access to the root, and the recorded identity is that inode.
import * as nodeFs from "node:fs";
import * as nodePath from "node:path";

// Injection points: only the fs/path surface used here, so tests
// can drive mac/win-shaped paths with a fake fs on any platform.
export interface FsCapabilitiesFs {
    realpathSync(path: string): string;
    statSync(path: string): { dev: number; ino: number };
}

export interface FsCapabilitiesPath {
    sep: string;
    resolve(...paths: string[]): string;
    relative(from: string, to: string): string;
    isAbsolute(path: string): boolean;
    parse(path: string): { root: string };
    dirname(path: string): string;
}

export interface FsCapabilitiesOptions {
    fsImpl?: FsCapabilitiesFs;
    pathImpl?: FsCapabilitiesPath;
    seedRoots?: string[];
    mountRoots?: string[];
    protectedFiles?: string[];
    sealedFiles?: string[];
    protectedDirs?: string[];
}

export interface ListedEntryInput {
    path?: unknown;
    isDirectory?: unknown;
    targetIsDirectory?: unknown;
    isFile?: unknown;
}

interface ListedEntry {
    realPath: string;
    isDirectory: boolean;
    isFile: boolean;
}

interface ReadRecord {
    realPath: string;
    dev: number | null;
    ino: number | null;
}

// Directory names that hold credentials. Any path containing one of
// these segments (case-insensitive) is denied for list/read/write/
// open via the bridge.
const SENSITIVE_SEGMENTS = new Set([
    ".ssh",
    ".gnupg",
    ".aws",
    ".azure",
    ".password-store",
    "keyrings",
    ".kube",
    ".docker",
    ".mozilla",
    ".thunderbird",
]);
// Credential locations identified by a parent/child segment pair.
const SENSITIVE_PAIRS = new Set([
    ".config/gh",
    ".config/gcloud",
    ".config/google-chrome",
    ".config/chromium",
    ".config/bravesoftware",
    ".config/microsoft-edge",
    ".config/vivaldi",
    ".config/1password",
    "application support/bravesoftware",
    "application support/microsoft edge",
    "application support/vivaldi",
    ".cargo/credentials.toml",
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
    ".npmrc",
    ".pypirc",
    ".envrc",
    ".yarnrc",
    ".yarnrc.yml",
]);

function isSensitiveBasename(base: string): boolean {
    return (
        SENSITIVE_FILES.has(base) ||
        base === ".env" ||
        base.startsWith(".env.") ||
        base.endsWith(".pem") ||
        base.endsWith(".key") ||
        base.endsWith(".tfvars") ||
        base.endsWith(".tfstate") ||
        base.endsWith(".tfstate.backup") ||
        base.endsWith(".kdbx")
    );
}

export class FsCapabilities {
    private readonly fs: FsCapabilitiesFs;
    private readonly path: FsCapabilitiesPath;
    private readonly caseInsensitivePaths: boolean;
    private readonly seedRoots = new Set<string>();
    private cwdRoots: string[] = [];
    private readonly browsedDirs = new Set<string>();
    private knownMounts: Set<string>;
    // Path key -> entry as displayed by a granted listing.
    private readonly listedEntries = new Map<string, ListedEntry>();
    private readonly protectedFiles = new Set<string>();
    private readonly sealedFiles = new Set<string>();
    private readonly protectedDirs = new Set<string>();
    // Path key -> identity pinned at read time.
    private readonly readFiles = new Map<string, ReadRecord>();

    constructor({
        fsImpl = nodeFs,
        pathImpl = nodePath,
        seedRoots = [],
        mountRoots = [],
        protectedFiles = [],
        sealedFiles = [],
        protectedDirs = [],
    }: FsCapabilitiesOptions = {}) {
        this.fs = fsImpl;
        this.path = pathImpl;
        // Windows paths are case-insensitive; POSIX ones are not.
        // (Sensitive-name matching below is always case-insensitive:
        // a ".SSH" directory is not a safe place either way.)
        this.caseInsensitivePaths = pathImpl.sep === "\\";
        // cwd grants in grant order (oldest first), capped; see
        // grantRoot. Seed roots above are exempt from the cap.
        // Known mount points only — NOT grants. A mount becomes a
        // root via grantMount() after main-side confirmation.
        this.knownMounts = new Set(mountRoots.map((root) => this._key(root)));
        // Sealed files (lastWindowState.json, versions_log.json):
        // like protected files, but not even openable externally —
        // the renderer never legitimately opens them.
        // Dirs whose files need a write confirmation (themes/
        // keyboards/fonts: persistence the renderer must not
        // rewrite silently, on any platform).
        for (const file of protectedFiles) this.protectFile(file);
        for (const file of sealedFiles) this.sealFile(file);
        for (const dir of protectedDirs) this.protectDir(dir);
        for (const root of seedRoots) this.grantRoot(root, { exempt: true });
    }

    private _normalize(p: string): string {
        return this.path.resolve(p);
    }

    private _key(p: string): string {
        const normalized = this._normalize(p);
        return this.caseInsensitivePaths ? normalized.toLowerCase() : normalized;
    }

    private _real(p: string): string {
        try {
            return this.fs.realpathSync(p);
        } catch {
            return this._normalize(p);
        }
    }

    private _isWithin(child: string, parent: string): boolean {
        const c = this.caseInsensitivePaths ? child.toLowerCase() : child;
        const p = this.caseInsensitivePaths ? parent.toLowerCase() : parent;
        const rel = this.path.relative(p, c);
        return rel === "" || (rel !== ".." && !rel.startsWith(`..${this.path.sep}`) && !this.path.isAbsolute(rel));
    }

    private _roots(): string[] {
        return [...this.seedRoots, ...this.cwdRoots, ...this.browsedDirs];
    }

    private _withinRoots(real: string): boolean {
        return this._roots().some((root) => this._isWithin(real, root));
    }

    // Sensitive check runs on both the named path and its realpath,
    // so a symlink into ~/.ssh is denied too.
    isSensitive(p: string): boolean {
        for (const candidate of [this._normalize(p), this._real(p)]) {
            const segments = candidate
                .split(this.path.sep)
                .filter(Boolean)
                .map((segment) => segment.toLowerCase());
            if (segments.some((segment) => SENSITIVE_SEGMENTS.has(segment))) return true;
            for (let i = 0; i + 1 < segments.length; i++) {
                if (SENSITIVE_PAIRS.has(`${segments[i]}/${segments[i + 1]}`)) return true;
            }
            if (isSensitiveBasename(segments[segments.length - 1] || "")) return true;
        }
        return false;
    }

    // Register a main-owned config file that the FS bridge must
    // never read/write. Call again once the file exists
    // so its realpath is captured too (symlink-to-config denial).
    protectFile(file: unknown): void {
        if (typeof file !== "string" || !this.path.isAbsolute(file)) return;
        this.protectedFiles.add(this._key(file));
        this.protectedFiles.add(this._key(this._real(file)));
    }

    isProtected(p: string): boolean {
        return (
            this.protectedFiles.has(this._key(p)) ||
            this.protectedFiles.has(this._key(this._real(p))) ||
            this.sealedFiles.has(this._key(p)) ||
            this.sealedFiles.has(this._key(this._real(p)))
        );
    }

    sealFile(file: unknown): void {
        if (typeof file !== "string" || !this.path.isAbsolute(file)) return;
        this.sealedFiles.add(this._key(file));
        this.sealedFiles.add(this._key(this._real(file)));
    }

    protectDir(dir: unknown): void {
        if (typeof dir !== "string" || !this.path.isAbsolute(dir)) return;
        // Store both spellings: the dir may not exist yet at
        // construction (asset mirror creates it later), and a
        // symlinked userData resolves differently once it does.
        this.protectedDirs.add(this._normalize(dir));
        this.protectedDirs.add(this._real(dir));
    }

    isInProtectedDir(p: string): boolean {
        for (const candidate of [this._normalize(p), this._real(p)]) {
            for (const dir of this.protectedDirs) {
                if (this._isWithin(candidate, dir)) return true;
            }
        }
        return false;
    }

    // Seed/cwd roots. The filesystem root is refused here: a
    // terminal `cd /` still shows a display-only ancestor listing,
    // and granting "/" as a browsable root requires the confirmed
    // mount grant. Sensitive dirs are refused as before.
    // cwd grants (exempt=false) are capped at the current dir
    // plus 4 recent: a long session of `cd` must not accumulate
    // an ever-growing readable tree. Revoking a cwd root does
    // not revoke dirs the user actually browsed (browsedDirs) or
    // confirmed mounts, and exempt seed roots never expire.
    grantRoot(dir: unknown, { exempt = false }: { exempt?: boolean } = {}): boolean {
        if (typeof dir !== "string" || !this.path.isAbsolute(dir) || this.isSensitive(dir)) return false;
        const real = this._real(dir);
        if (real === this.path.parse(real).root) return false;
        if (exempt) {
            this.seedRoots.add(real);
            return true;
        }
        if (this.seedRoots.has(real)) return true;
        this.cwdRoots = this.cwdRoots.filter((root) => root !== real);
        this.cwdRoots.push(real);
        while (this.cwdRoots.length > 5) this.cwdRoots.shift();
        return true;
    }

    setMountRoots(roots: string[]): void {
        this.knownMounts = new Set(roots.map((root) => this._key(root)));
    }

    isKnownMount(dir: string): boolean {
        return this.knownMounts.has(this._key(dir)) || this.knownMounts.has(this._key(this._real(dir)));
    }

    // Policy for a renderer-originated mount grant request. A mount
    // already covered by a granted root needs nothing; any other
    // known mount needs the main-side confirmation dialog, because
    // the bridge call itself carries no proof of a disk-view click.
    mountGrantVerdict(dir: string): { known: boolean; needsConfirmation: boolean; alreadyGranted: boolean } {
        if (!this.isKnownMount(dir) || this.isSensitive(dir)) {
            return { known: false, needsConfirmation: false, alreadyGranted: false };
        }
        const alreadyGranted = this._withinRoots(this._real(dir));
        return { known: true, needsConfirmation: !alreadyGranted, alreadyGranted };
    }

    // Grant exactly this mount root. `confirmed` must be true when
    // the verdict says confirmation is needed — the IPC handler
    // passes it only after the user allows the main-side dialog.
    grantMount(dir: string, confirmed = false): boolean {
        const verdict = this.mountGrantVerdict(dir);
        if (!verdict.known) return false;
        if (verdict.needsConfirmation && !confirmed) return false;
        this.browsedDirs.add(this._real(dir));
        return true;
    }

    // May the renderer list/watch this directory? Returns
    // { ok, grant } — grant means a successful listing makes the dir
    // a browsed root and records its entries; ancestor listings are
    // display-only (grant=false, entries never recorded).
    canList(dir: string): { ok: boolean; grant: boolean } {
        if (this.isSensitive(dir) || this.isProtected(dir)) return { ok: false, grant: false };
        const real = this._real(dir);
        const entry = this.listedEntries.get(this._key(dir));
        // A displayed symlink dir only chains inside the roots; an
        // escape target was never recorded (recordListing), and this
        // re-check covers a target swapped after listing.
        if (entry && entry.isDirectory && this._withinRoots(real)) return { ok: true, grant: true };
        for (const root of this._roots()) {
            if (this._isWithin(real, root)) return { ok: true, grant: true };
        }
        for (const root of this._roots()) {
            if (this._isWithin(root, real)) return { ok: true, grant: false };
        }
        return { ok: false, grant: false };
    }

    // Watching requires a granted (not display-only) directory:
    // ancestor watch would leak change events for dirs the user
    // never opened.
    canWatch(dir: string): boolean {
        return this.canList(dir).grant;
    }

    recordListing(dir: string, entries: readonly (ListedEntryInput | null | undefined)[], grant: boolean): void {
        // Display-only (ancestor) listings record nothing: their
        // entries must not become capabilities, or listing / would
        // chain into listing/reading /etc/passwd.
        if (!grant) return;
        // Defence in depth: only dirs inside the roots become
        // browsed roots (grantMount/grantRoot add roots explicitly).
        if (!this._withinRoots(this._real(dir))) return;
        this.browsedDirs.add(this._real(dir));
        for (const entry of entries) {
            if (!entry || typeof entry.path !== "string") continue;
            if (this.isSensitive(entry.path) || this.isProtected(entry.path)) continue;
            const realPath = this._real(entry.path);
            // Symlink escape: the displayed name is inside a root
            // but its target is not — recording it would let the
            // bridge read/list outside every grant.
            if (!this._withinRoots(realPath)) continue;
            this.listedEntries.set(this._key(entry.path), {
                realPath,
                isDirectory: !!entry.isDirectory || !!entry.targetIsDirectory,
                isFile: !!entry.isFile,
            });
        }
    }

    canRead(file: string): boolean {
        if (this.isProtected(file) || this.isSensitive(file)) return false;
        const entry = this.listedEntries.get(this._key(file));
        if (!entry || !entry.isFile) return false;
        // The entry must still resolve to what the listing saw; a
        // swapped symlink target is a different file than displayed.
        return this._real(file) === entry.realPath && this._withinRoots(entry.realPath);
    }

    recordRead(file: string): void {
        if (this.isProtected(file) || this.isSensitive(file)) return;
        // Pin the identity (dev+ino of the resolved target), not
        // just the path: a rename/symlink swap between read and
        // save must not redirect the editor write. ino 0 (some
        // Windows filesystems) means no usable identity.
        let dev: number | null = null;
        let ino: number | null = null;
        try {
            const stat = this.fs.statSync(file);
            if (stat.ino) {
                dev = stat.dev;
                ino = stat.ino;
            }
        } catch {
            // Identity unknown; canWrite falls back to realpath.
        }
        this.readFiles.set(this._key(file), { realPath: this._real(file), dev, ino });
    }

    // Does this stat (from the opened write handle) still name
    // the file that was read? The handle pins the inode, so a
    // path swap after open cannot redirect the write; this check
    // catches a swap that happened before open.
    matchesRecordedIdentity(file: string, stat: { dev: number; ino: number }): boolean {
        const recorded = this.readFiles.get(this._key(file));
        if (!recorded) return false;
        if (recorded.ino === null) return true;
        return stat.dev === recorded.dev && stat.ino === recorded.ino;
    }

    canWrite(file: string): boolean {
        if (this.isProtected(file) || this.isSensitive(file)) return false;
        const recorded = this.readFiles.get(this._key(file));
        if (!recorded || !this._withinRoots(recorded.realPath)) return false;
        let stat;
        try {
            stat = this.fs.statSync(file);
        } catch {
            // Save-after-delete: recreating is the editor's normal
            // case, but only while the parent dir is still inside
            // a granted root.
            try {
                return this._withinRoots(this.fs.realpathSync(this.path.dirname(file)));
            } catch {
                return false;
            }
        }
        // Still exists: must resolve to the same target that was
        // read, and be the same inode (a replaced file at the
        // same path is a different file than the one displayed).
        if (this._real(file) !== recorded.realPath) return false;
        return this.matchesRecordedIdentity(file, stat);
    }

    // Dotfiles and config paths are persistence targets (.bashrc,
    // ~/.config/..., .git/config): main asks the user to confirm
    // before the bridge writes them, even after an editor read.
    requiresWriteConfirmation(file: string): boolean {
        // Protected dirs (themes/keyboards/fonts) prompt on every
        // platform: on macOS/Windows userData has no .config
        // segment, so the segment rules below never fired there.
        if (this.isInProtectedDir(file)) return true;
        const segments = this._normalize(file)
            .split(this.path.sep)
            .filter(Boolean)
            .map((segment) => segment.toLowerCase());
        const base = segments[segments.length - 1] || "";
        return base.startsWith(".") || segments.includes(".config") || segments.includes(".git");
    }

    canOpen(target: string): boolean {
        // Exact main-owned config files may open in the user's
        // external editor; that grants no bridge read/write.
        // Sealed files may not open at all.
        if (this.protectedFiles.has(this._key(target)) || this.protectedFiles.has(this._key(this._real(target)))) {
            return true;
        }
        if (this.isProtected(target)) return false;
        if (this.isSensitive(target)) return false;
        if (this.listedEntries.has(this._key(target))) return true;
        const real = this._real(target);
        return this._roots().some((root) => real === root);
    }

    canExists(target: string): boolean {
        if (this.isProtected(target) || this.listedEntries.has(this._key(target))) return true;
        if (this.isKnownMount(target)) return true;
        return this.canList(target).ok;
    }
}

// Display-only (ancestor) listings return names and kinds only —
// sizes/mtimes of directories the user never opened are not the
// renderer's business. The file browser renders "--"
// for the missing fields, exactly as for lstat failures.
export interface DisplayEntryInput {
    name: string;
    path: string;
    isDirectory?: unknown;
    isFile?: unknown;
    isSymbolicLink?: unknown;
    targetIsDirectory?: unknown;
    lstatFailed?: unknown;
}

export interface DisplayEntry {
    name: string;
    path: string;
    isDirectory: boolean;
    isFile: boolean;
    isSymbolicLink: boolean;
    targetIsDirectory: boolean;
    lstatFailed?: true;
}

export function displayOnlyEntries(entries: readonly DisplayEntryInput[]): DisplayEntry[] {
    return entries.map((entry) => ({
        name: entry.name,
        path: entry.path,
        isDirectory: !!entry.isDirectory,
        isFile: !!entry.isFile,
        isSymbolicLink: !!entry.isSymbolicLink,
        targetIsDirectory: !!entry.targetIsDirectory,
        ...(entry.lstatFailed ? { lstatFailed: true } : {}),
    }));
}
