"use strict";

// One-time userData migration for the fork rename.
//
// The productName change (eDEX-UI -> eDEX-UI Community) moves the
// userData directory, which would silently reset every existing
// install's settings/themes/keyboards/fonts. On startup, if the new
// userData has no settings.json yet and the old eDEX-UI userData
// does, copy the user-owned items across once. Existing files in the
// new directory are never overwritten, symlinks are never followed
// (neither as sources nor as destination parents), and any failure
// is logged and ignored: migration must never block startup.

const fs = require("fs");
const path = require("path");

const MIGRATION_ITEMS = ["settings.json", "shortcuts.json", "themes", "keyboards", "fonts"];
const MAX_FILES = 10000;
const MAX_FILE_BYTES = 64 * 1024 * 1024;

/**
 * @typedef {{ rel: string, type: "file" | "dir" | "symlink" | "other" }} TreeEntry
 */

/**
 * Pure planning: given the old tree's entries and the set of relative
 * paths already present in the new tree, decide which files to copy.
 * Only allowlisted top-level items, regular files only, never onto an
 * existing path, and nothing under a destination symlink.
 * @param {TreeEntry[]} oldEntries
 * @param {TreeEntry[]} newEntries
 * @returns {{ copies: string[], skipped: string[] }}
 */
function planUserDataMigration(oldEntries, newEntries) {
    const existing = new Set(newEntries.map((e) => e.rel));
    const destSymlinks = newEntries.filter((e) => e.type === "symlink").map((e) => e.rel);
    const copies = [];
    const skipped = [];
    for (const entry of oldEntries) {
        const top = entry.rel.split("/")[0];
        if (!MIGRATION_ITEMS.includes(top) || entry.rel.includes("..")) {
            skipped.push(entry.rel);
            continue;
        }
        if (entry.type !== "file") {
            if (entry.type === "symlink") skipped.push(entry.rel);
            continue;
        }
        if (existing.has(entry.rel)) {
            skipped.push(entry.rel);
            continue;
        }
        if (destSymlinks.some((s) => entry.rel === s || entry.rel.startsWith(`${s}/`))) {
            skipped.push(entry.rel);
            continue;
        }
        copies.push(entry.rel);
    }
    return { copies, skipped };
}

/**
 * Recursively list a tree without following symlinks.
 * @param {string} root
 * @returns {TreeEntry[]}
 */
function listTree(root) {
    /** @type {TreeEntry[]} */
    const entries = [];
    const walk = (/** @type {string} */ dir, /** @type {string} */ prefix, /** @type {number} */ depth) => {
        if (depth > 8 || entries.length > MAX_FILES) return;
        let names;
        try {
            names = fs.readdirSync(dir);
        } catch {
            return;
        }
        for (const name of names) {
            const rel = prefix ? `${prefix}/${name}` : name;
            let stat;
            try {
                stat = fs.lstatSync(path.join(dir, name));
            } catch {
                continue;
            }
            if (stat.isSymbolicLink()) entries.push({ rel, type: "symlink" });
            else if (stat.isDirectory()) {
                entries.push({ rel, type: "dir" });
                walk(path.join(dir, name), rel, depth + 1);
            } else if (stat.isFile()) entries.push({ rel, type: "file" });
            else entries.push({ rel, type: "other" });
        }
    };
    walk(root, "", 0);
    return entries;
}

/**
 * Run the migration. Returns the list of copied relative paths
 * (empty when not applicable). Never throws.
 * @param {string} newUserDataDir
 * @param {string} oldUserDataDir
 * @param {(message: string) => void} log
 * @returns {string[]}
 */
function migrateUserData(newUserDataDir, oldUserDataDir, log) {
    try {
        if (path.resolve(newUserDataDir) === path.resolve(oldUserDataDir)) return [];
        const newSettings = path.join(newUserDataDir, "settings.json");
        const oldSettings = path.join(oldUserDataDir, "settings.json");
        if (fs.existsSync(newSettings)) return [];
        let oldStat;
        try {
            oldStat = fs.lstatSync(oldSettings);
        } catch {
            return [];
        }
        if (!oldStat.isFile() || oldStat.isSymbolicLink()) return [];

        const oldEntries = listTree(oldUserDataDir).filter((e) => MIGRATION_ITEMS.includes(e.rel.split("/")[0]));
        const newEntries = listTree(newUserDataDir);
        const { copies, skipped } = planUserDataMigration(oldEntries, newEntries);
        if (copies.length === 0) return [];

        const copied = [];
        for (const rel of copies.slice(0, MAX_FILES)) {
            const src = path.join(oldUserDataDir, ...rel.split("/"));
            const dest = path.join(newUserDataDir, ...rel.split("/"));
            try {
                const stat = fs.lstatSync(src);
                if (!stat.isFile() || stat.isSymbolicLink()) continue;
                if (stat.size > MAX_FILE_BYTES) {
                    log(`userData migration: skipping oversized ${rel} (${stat.size} bytes)`);
                    continue;
                }
                // Check destination parents before mkdir: creating
                // directories through a symlinked parent would write
                // outside userData. Only existing components can be
                // symlinks; missing ones are created by mkdir below.
                let parent = path.dirname(dest);
                let parentIsSymlink = false;
                while (path.resolve(parent) !== path.resolve(newUserDataDir)) {
                    try {
                        if (fs.lstatSync(parent).isSymbolicLink()) {
                            parentIsSymlink = true;
                            break;
                        }
                    } catch {
                        // Does not exist yet; ancestors above may.
                    }
                    parent = path.dirname(parent);
                }
                if (!parentIsSymlink) fs.mkdirSync(path.dirname(dest), { recursive: true });
                if (parentIsSymlink) {
                    log(`userData migration: skipping ${rel} (destination parent is a symlink)`);
                    continue;
                }
                fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
                copied.push(rel);
            } catch (err) {
                log(`userData migration: could not copy ${rel}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        if (copied.length > 0) {
            log(
                `userData migration: copied ${copied.length} file(s) from ${oldUserDataDir} ` +
                    `to ${newUserDataDir} (settings carry over once; old directory left untouched)`
            );
        }
        if (skipped.length > 0) {
            log(`userData migration: skipped ${skipped.length} item(s) (existing, symlink, or not migrated)`);
        }
        return copied;
    } catch (err) {
        log(`userData migration failed (continuing startup): ${err instanceof Error ? err.message : String(err)}`);
        return [];
    }
}

module.exports = { MIGRATION_ITEMS, planUserDataMigration, migrateUserData };
