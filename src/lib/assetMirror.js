// Mirror bundled assets (themes/keyboards/fonts) into userData
// without clobbering user edits (Phase 12a). A manifest in the
// destination dir records the sha256 of each file as last mirrored
// from the bundle:
// - dest missing            -> copy, record hash
// - dest == last mirrored   -> bundle updated: copy, record hash
// - dest != last mirrored   -> user edited it: preserve, always
// - no manifest entry       -> legacy install; a differing dest is
//   indistinguishable from a user edit, so preserve it (delete the
//   file to receive the bundled version) and record the bundle
//   hash so the preserve decision sticks.
// The old size+mtime heuristic overwrote any same-name theme whose
// size changed, user edit or not.
//
// mirrorAssetsAsync (Phase 12b) is the boot path: the sync mirror
// hashed ~750KB on both sides before the window existed (~98ms
// fresh install, ~6ms warm, measured), so it now runs after window
// creation and the theme/keyboard bridge handlers await it. The
// sync version stays for tests and any caller that cannot await.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { writeFileAtomicSync, writeFileAtomic, copyFileAtomicSync, copyFileAtomic } = require("./atomicWrite.js");

const MANIFEST_NAME = ".edex-mirror-manifest";

function hashBuffer(buf) {
    return crypto.createHash("sha256").update(buf).digest("hex");
}

/**
 * Pure per-file decision shared by the sync and async mirrors.
 * @param {string} srcHash
 * @param {string | null} destHash null when dest is missing
 * @param {string | undefined} lastMirrored manifest entry
 * @returns {{ action: "copy" | "preserve" | "skip", recordHash: string | null }}
 */
function mirrorDecision(srcHash, destHash, lastMirrored) {
    if (destHash === srcHash) {
        return { action: "skip", recordHash: lastMirrored !== srcHash ? srcHash : null };
    }
    if (destHash !== null && lastMirrored !== destHash) {
        // User-edited (or legacy unknown): preserve. Record the
        // bundle hash once so later bundle updates still preserve
        // instead of flip-flopping.
        return { action: "preserve", recordHash: lastMirrored === undefined ? srcHash : null };
    }
    return { action: "copy", recordHash: srcHash };
}

function parseManifest(raw) {
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

function mirrorAssets(srcDir, destDir) {
    let manifest = {};
    try {
        manifest = parseManifest(fs.readFileSync(path.join(destDir, MANIFEST_NAME), "utf-8"));
    } catch {
        // No manifest yet.
    }
    let manifestChanged = false;
    for (const name of fs.readdirSync(srcDir)) {
        const src = path.join(srcDir, name);
        const dest = path.join(destDir, name);
        let srcStat;
        try {
            srcStat = fs.statSync(src);
        } catch {
            continue;
        }
        if (!srcStat.isFile()) continue;
        const srcHash = hashBuffer(fs.readFileSync(src));
        /** @type {string | null} */
        let destHash = null;
        try {
            destHash = hashBuffer(fs.readFileSync(dest));
        } catch {
            // Missing destination: copy below.
        }
        const decision = mirrorDecision(srcHash, destHash, manifest[name]);
        if (decision.action === "copy") copyFileAtomicSync(src, dest);
        if (decision.recordHash !== null) {
            manifest[name] = decision.recordHash;
            manifestChanged = true;
        }
    }
    if (manifestChanged) {
        writeFileAtomicSync(path.join(destDir, MANIFEST_NAME), JSON.stringify(manifest, null, 2));
    }
}

async function mirrorAssetsAsync(srcDir, destDir) {
    await fs.promises.mkdir(destDir, { recursive: true });
    let manifest = {};
    try {
        manifest = parseManifest(await fs.promises.readFile(path.join(destDir, MANIFEST_NAME), "utf-8"));
    } catch {
        // No manifest yet.
    }
    let manifestChanged = false;
    const names = await fs.promises.readdir(srcDir);
    await Promise.all(
        names.map(async (name) => {
            const src = path.join(srcDir, name);
            const dest = path.join(destDir, name);
            let srcStat;
            try {
                srcStat = await fs.promises.stat(src);
            } catch {
                return;
            }
            if (!srcStat.isFile()) return;
            const srcHash = hashBuffer(await fs.promises.readFile(src));
            /** @type {string | null} */
            let destHash = null;
            try {
                destHash = hashBuffer(await fs.promises.readFile(dest));
            } catch {
                // Missing destination: copy below.
            }
            const decision = mirrorDecision(srcHash, destHash, manifest[name]);
            if (decision.action === "copy") await copyFileAtomic(src, dest);
            if (decision.recordHash !== null) {
                manifest[name] = decision.recordHash;
                manifestChanged = true;
            }
        })
    );
    if (manifestChanged) {
        await writeFileAtomic(path.join(destDir, MANIFEST_NAME), JSON.stringify(manifest, null, 2));
    }
}

module.exports = { mirrorAssets, mirrorAssetsAsync, mirrorDecision, MANIFEST_NAME };
