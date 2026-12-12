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
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const MANIFEST_NAME = ".edex-mirror-manifest";

function hashFile(file) {
    return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function readManifest(destDir) {
    try {
        const parsed = JSON.parse(fs.readFileSync(path.join(destDir, MANIFEST_NAME), "utf-8"));
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

function mirrorAssets(srcDir, destDir) {
    const manifest = readManifest(destDir);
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
        const srcHash = hashFile(src);
        /** @type {string | null} */
        let destHash = null;
        try {
            destHash = hashFile(dest);
        } catch {
            // Missing destination: copy below.
        }
        if (destHash === srcHash) {
            if (manifest[name] !== srcHash) {
                manifest[name] = srcHash;
                manifestChanged = true;
            }
            continue;
        }
        const lastMirrored = manifest[name];
        if (destHash !== null && lastMirrored !== destHash) {
            // User-edited (or legacy unknown): preserve. Record the
            // bundle hash once so later bundle updates still
            // preserve instead of flip-flopping.
            if (lastMirrored === undefined) {
                manifest[name] = srcHash;
                manifestChanged = true;
            }
            continue;
        }
        fs.copyFileSync(src, dest);
        manifest[name] = srcHash;
        manifestChanged = true;
    }
    if (manifestChanged) {
        fs.writeFileSync(path.join(destDir, MANIFEST_NAME), JSON.stringify(manifest, null, 2));
    }
}

module.exports = { mirrorAssets, MANIFEST_NAME };
