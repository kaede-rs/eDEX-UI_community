// Prune prebuild-src/node_modules before electron-builder packs it
// (Phase 10b). Removes code the packaged app never loads:
// - @napi-rs/canvas: pdfjs-dist optional dep for Node-side rendering;
//   the renderer uses Chromium canvas, so ~66MB of native binaries go.
// - pdfjs-dist non-legacy builds (build/, web/, types/): docReader
//   imports legacy/build only; cmaps/standard_fonts/wasm/iccs stay.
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

remove("@napi-rs");
for (const part of ["build", "web", "types", "image_decoders"]) {
    remove(path.join("pdfjs-dist", part));
}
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
