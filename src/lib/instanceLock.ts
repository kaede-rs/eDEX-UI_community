// Single-instance lock. Electrobun has no single-instance API,
// so: lockfile with pid + process-incarnation identity; a second
// launch drops a focus-request file the first instance watches,
// then exits. File-based because it works the same on
// Linux/macOS/Windows without a socket path dance. Lives in lib
// (not main/boot) so the races below are unit-testable.
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { writeFileAtomicSync } from "./atomicWrite.js";

export interface InstanceLock {
    release: () => void;
    onFocusRequest: (callback: () => void) => void;
}

export interface AcquireInstanceLockOptions {
    // Relaunch handoff: the parent spawns the child while still
    // holding the lock, then releases. The child waits up to
    // waitMs for the holder to go away instead of focusing it
    // and exiting. Normal second launches pass 0.
    waitMs?: number;
}

function pidAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (err) {
        // EPERM means the process exists but is not ours to signal.
        return (err as NodeJS.ErrnoException).code === "EPERM";
    }
}

// Process start time from /proc (field 22, clock ticks since
// boot): pid + starttime identifies one process incarnation, so
// a recycled pid cannot impersonate a crashed holder forever.
function procStartTime(pid: number): string | null {
    try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf-8");
        // comm may contain spaces/parens; fields resume after ") ".
        const rest = stat.slice(stat.lastIndexOf(") ") + 2).split(" ");
        return rest[19] ?? null; // field 22 overall = index 19 here
    } catch {
        return null;
    }
}

interface LockRecord {
    pid: number;
    token: string;
    startTime: string | null;
    createdAt: number;
}

function parseLockRecord(raw: string): LockRecord | null {
    try {
        const parsed = JSON.parse(raw) as Partial<LockRecord>;
        if (typeof parsed.pid === "number" && typeof parsed.token === "string") {
            return {
                pid: parsed.pid,
                token: parsed.token,
                startTime: typeof parsed.startTime === "string" ? parsed.startTime : null,
                createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : 0,
            };
        }
    } catch {
        // Legacy plain-pid lockfile (pre-identity format).
        const pid = Number.parseInt(raw.trim(), 10);
        if (Number.isInteger(pid) && pid > 0) return { pid, token: "", startTime: null, createdAt: 0 };
    }
    return null;
}

function lockHolderAlive(record: LockRecord, lockFile: string): boolean {
    if (record.pid === process.pid || !pidAlive(record.pid)) return false;
    if (record.startTime !== null) {
        // Identity check: same pid, different incarnation = stale.
        return procStartTime(record.pid) === record.startTime;
    }
    // No start time available (non-Linux / legacy lock): fall back
    // to heartbeat freshness. The holder touches the lockfile
    // every 30s; a crashed holder's lock goes stale within 2min
    // even if its pid was recycled by a long-lived process.
    try {
        return Date.now() - fs.statSync(lockFile).mtimeMs < 120_000;
    } catch {
        return false;
    }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// Read the holder record, retrying briefly while the file is
// empty/unparseable: a starter that created the lockfile but has
// not written its record yet (legacy openSync("wx") path, or a
// crash-planted empty file being filled) must not read as stale
// and get renamed away under its owner. After the grace window
// an unparseable lock really is stale.
async function readLockRecord(lockFile: string): Promise<LockRecord | null> {
    const deadline = Date.now() + 500;
    for (;;) {
        let raw: string;
        try {
            raw = fs.readFileSync(lockFile, "utf-8");
        } catch {
            return null; // Gone/unreadable: caller retries creation.
        }
        const record = parseLockRecord(raw);
        if (record) return record;
        if (Date.now() >= deadline) return null;
        await sleep(25);
    }
}

// Create the lockfile with its record already complete: write a
// temp file, then linkSync it into place (atomic, fails EEXIST
// if a holder exists). No empty-file window for a concurrent
// starter to misread as stale.
function createLockFile(lockFile: string, record: LockRecord): void {
    const tmp = `${lockFile}.tmp-${process.pid}-${randomBytes(6).toString("hex")}`;
    try {
        fs.writeFileSync(tmp, JSON.stringify(record), { flag: "wx" });
        try {
            fs.linkSync(tmp, lockFile);
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code === "EEXIST") throw err;
            // Filesystem without hard links: fall back to the
            // exclusive-create path (readers grace-retry above).
            const fd = fs.openSync(lockFile, "wx");
            try {
                fs.writeSync(fd, JSON.stringify(record));
            } finally {
                fs.closeSync(fd);
            }
        }
    } finally {
        try {
            fs.unlinkSync(tmp);
        } catch {
            // Temp already gone; the lock outcome stands.
        }
    }
}

export async function acquireInstanceLock(
    userDataDir: string,
    options: AcquireInstanceLockOptions = {}
): Promise<InstanceLock | null> {
    const lockFile = path.join(userDataDir, ".instance.lock");
    const focusFile = path.join(userDataDir, ".instance.focus");
    const token = `${process.pid}-${Date.now()}-${randomBytes(8).toString("hex")}`;
    const waitDeadline = Date.now() + (options.waitMs ?? 0);
    for (let attempt = 0; ; attempt++) {
        try {
            createLockFile(lockFile, {
                pid: process.pid,
                token,
                startTime: procStartTime(process.pid),
                createdAt: Date.now(),
            });
            let watcher: fs.FSWatcher | null = null;
            let lastFocusMtime = 0;
            try {
                lastFocusMtime = fs.statSync(focusFile).mtimeMs;
            } catch {
                // No focus request yet.
            }
            // Heartbeat for platforms without /proc start times.
            const heartbeat = setInterval(() => {
                try {
                    const current = parseLockRecord(fs.readFileSync(lockFile, "utf-8"));
                    if (current?.token === token) {
                        const now = new Date();
                        fs.utimesSync(lockFile, now, now);
                    }
                } catch {
                    // Lock gone/replaced; release() handles cleanup.
                }
            }, 30_000);
            heartbeat.unref();
            let released = false;
            return {
                release: () => {
                    if (released) return;
                    released = true;
                    clearInterval(heartbeat);
                    watcher?.close();
                    try {
                        if (parseLockRecord(fs.readFileSync(lockFile, "utf-8"))?.token === token) {
                            fs.unlinkSync(lockFile);
                        }
                    } catch {
                        // Already gone; nothing to release.
                    }
                },
                onFocusRequest: (callback) => {
                    // Watch the directory: the focus file may not
                    // exist yet, and atomic rewrites replace it.
                    // filename is not guaranteed on every platform;
                    // a null filename means "check anyway".
                    watcher = fs.watch(userDataDir, (_event, filename) => {
                        if (filename && filename !== path.basename(focusFile)) return;
                        try {
                            const mtime = fs.statSync(focusFile).mtimeMs;
                            if (mtime !== lastFocusMtime) {
                                lastFocusMtime = mtime;
                                callback();
                            }
                        } catch {
                            // Raced with a rewrite; next event covers it.
                        }
                    });
                    watcher.unref();
                },
            };
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
            const record = await readLockRecord(lockFile);
            if (record && lockHolderAlive(record, lockFile)) {
                if (Date.now() < waitDeadline) {
                    // Relaunch handoff: parent still holds the
                    // lock and is about to release it; wait
                    // instead of focusing/exiting.
                    await sleep(100);
                    continue;
                }
                // Live holder: ask it to focus, then bow out.
                try {
                    writeFileAtomicSync(focusFile, String(Date.now()));
                } catch {
                    // Focus is best-effort; exiting is not.
                }
                return null;
            }
            if (attempt >= 10 && Date.now() >= waitDeadline) return null;
            // Stale lock: clear by renaming to a unique name first,
            // so two simultaneous starters cannot unlink each
            // other's fresh lock — only the renamer proceeds, the
            // loser retries and sees the winner's live lock.
            const staleName = `${lockFile}.stale-${process.pid}-${randomBytes(4).toString("hex")}`;
            try {
                fs.renameSync(lockFile, staleName);
                fs.unlinkSync(staleName);
            } catch {
                // Someone else cleared/replaced it; retry the loop.
                await sleep(25);
            }
        }
    }
}
