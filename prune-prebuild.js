// Prune prebuild-src/node_modules before electron-builder packs it.
// Removes code the packaged app never loads:
// - @napi-rs/canvas: pdfjs-dist optional dep for Node-side rendering;
//   the renderer uses Chromium canvas, so ~66MB of native binaries go.
// - pdfjs-dist: docReader imports legacy/build/pdf.min.mjs with
//   legacy/build/pdf.worker.min.mjs as worker, plus cmaps/ (all 169
//   are CJK encodings — removing any breaks that encoding's PDFs),
//   standard_fonts/, wasm/ and iccs/ (wired via wasmUrl/iccUrl).
//   Everything else goes: non-legacy build/web/types/image_decoders,
//   legacy/web (viewer UI we do not use), legacy/image_decoders
//   (Node-side), the unminified duplicates, pdf.sandbox.* (scripting
//   is never enabled), pdf.renderer.* (unreferenced), and
//   wasm/quickjs-eval.* (the sandbox's JS engine). pdfjs-dist drops
//   from ~20.5MB to ~4.5MB in the ASAR.
// - *.map source maps everywhere: only DevTools reads them, and
//   packaged builds have DevTools disabled.
// - node-pty prebuilds for other OSes (win32 alone is ~58MB); the
//   target's own build/Release from electron-rebuild stays.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "prebuild-src", "node_modules");
let removedBytes = 0;

function remove(rel) {
    const target = path.join(root, rel);
    try {
        const stat = fs.statSync(target);
        removedBytes += stat.isDirectory() ? dirSize(target) : stat.size;
        fs.rmSync(target, { recursive: true, force: true });
        console.log(`pruned ${rel}`);
    } catch {
        // Not present (different platform install): nothing to do.
    }
}

function dirSize(dir) {
    let total = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        total += entry.isDirectory() ? dirSize(full) : fs.statSync(full).size;
    }
    return total;
}

// Remove every file under root matching `predicate(relPath)`, then
// drop directories left empty. Used for source maps, whose locations
// vary per package.
function removeMatching(predicate) {
    let removedFiles = 0;
    let removed = 0;
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(full);
                try {
                    fs.rmdirSync(full);
                } catch {
                    // Not empty: keep.
                }
            } else if (predicate(path.relative(root, full))) {
                removed += fs.statSync(full).size;
                fs.rmSync(full, { force: true });
                removedFiles++;
            }
        }
    };
    try {
        walk(root);
    } catch {
        // No node_modules (should not happen): nothing to do.
    }
    removedBytes += removed;
    console.log(`pruned ${removedFiles} source maps (${(removed / 1048576).toFixed(1)} MiB)`);
}

remove("@napi-rs");
for (const part of ["build", "web", "types", "image_decoders", "legacy/web", "legacy/image_decoders"]) {
    remove(path.join("pdfjs-dist", part));
}
// legacy/build keeps exactly the two files docReader loads.
const pdfBuildDir = path.join(root, "pdfjs-dist", "legacy", "build");
const keepPdfBuild = new Set(["pdf.min.mjs", "pdf.worker.min.mjs"]);
try {
    for (const name of fs.readdirSync(pdfBuildDir)) {
        if (!keepPdfBuild.has(name)) remove(path.join("pdfjs-dist", "legacy", "build", name));
    }
} catch {
    // pdfjs-dist layout changed: the packaged PDF check will catch it.
}
for (const name of ["quickjs-eval.js", "quickjs-eval.wasm", "LICENSE_QUICKJS", "LICENSE_PDFJS_QUICKJS"]) {
    remove(path.join("pdfjs-dist", "wasm", name));
}
removeMatching((rel) => rel.endsWith(".map"));
const keepPrebuild = `${process.platform}-${process.arch}`;
const prebuildsDir = path.join(root, "node-pty", "prebuilds");
try {
    for (const name of fs.readdirSync(prebuildsDir)) {
        if (name !== keepPrebuild) remove(path.join("node-pty", "prebuilds", name));
    }
} catch {
    // No prebuilds dir: electron-rebuild output is what ships.
}

console.log(`prune-prebuild: removed ${(removedBytes / 1048576).toFixed(1)} MiB`);
