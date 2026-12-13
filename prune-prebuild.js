// Prune prebuild-src/node_modules before electron-builder packs it.
// Run with Bun: `bun prune-prebuild.js`.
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
// fs.rmSync (not Bun.$ rm): prune also runs on Windows.
import fs from "node:fs";
import path from "node:path";

const prebuildDir = path.join(import.meta.dirname, "prebuild-src");
const root = path.join(prebuildDir, "node_modules");
let removedBytes = 0;

async function pathSize(target) {
    let total = 0;
    for await (const p of new Bun.Glob("**/*").scan({ cwd: target, absolute: true, onlyFiles: true })) {
        total += Bun.file(p).size;
    }
    return total;
}

async function remove(rel) {
    const target = path.join(root, rel);
    if (!fs.existsSync(target)) return; // different platform install
    removedBytes += fs.statSync(target).isDirectory() ? await pathSize(target) : Bun.file(target).size;
    fs.rmSync(target, { recursive: true, force: true });
    console.log(`pruned ${rel}`);
}

// Remove every file under root matching a glob, then drop directories
// left empty. Used for source maps / type declarations, whose
// locations vary per package.
async function removeGlob(pattern, label) {
    let removedFiles = 0;
    let removed = 0;
    const dirs = new Set();
    for await (const p of new Bun.Glob(pattern).scan({ cwd: root, absolute: true, onlyFiles: true })) {
        removed += Bun.file(p).size;
        dirs.add(path.dirname(p));
        fs.rmSync(p, { force: true });
        removedFiles++;
    }
    // Deepest first so parents can empty out in the same pass.
    const sorted = [...dirs].sort((a, b) => b.length - a.length);
    for (const dir of sorted) {
        let current = dir;
        while (current.startsWith(root) && current !== root) {
            try {
                fs.rmdirSync(current);
            } catch {
                break; // Not empty: keep.
            }
            current = path.dirname(current);
        }
    }
    removedBytes += removed;
    console.log(`pruned ${removedFiles} ${label} (${(removed / 1048576).toFixed(1)} MiB)`);
}

await remove("@napi-rs");
for (const part of ["build", "web", "types", "image_decoders", "legacy/web", "legacy/image_decoders"]) {
    await remove(path.join("pdfjs-dist", part));
}
// legacy/build keeps exactly the two files docReader loads.
const pdfBuildDir = path.join(root, "pdfjs-dist", "legacy", "build");
const keepPdfBuild = new Set(["pdf.min.mjs", "pdf.worker.min.mjs"]);
if (fs.existsSync(pdfBuildDir)) {
    for (const name of fs.readdirSync(pdfBuildDir)) {
        if (!keepPdfBuild.has(name)) await remove(path.join("pdfjs-dist", "legacy", "build", name));
    }
} // else pdfjs-dist layout changed: the packaged PDF check will catch it.
for (const name of ["quickjs-eval.js", "quickjs-eval.wasm", "LICENSE_QUICKJS", "LICENSE_PDFJS_QUICKJS"]) {
    await remove(path.join("pdfjs-dist", "wasm", name));
}
await removeGlob("**/*.map", "source maps");
// Type declarations / TS sources: never loaded at runtime
// (~2.4MB / 318 files measured in the ASAR).
await removeGlob("**/*.ts", "type declarations");
await removeGlob("**/*.d.mts", "type declarations (mts)");
await removeGlob("**/*.d.cts", "type declarations (cts)");
// Package source trees whose entry point is a dist/lib bundle:
// howler (dist/), opentype.js (dist/), font-finder/font-ligatures
// (dist/), @xterm/* (lib/), node-pty (lib/ + build/Release).
for (const rel of [
    "howler/src",
    "opentype.js/src",
    "opentype.js/examples",
    "opentype.js/bin",
    "opentype.js/externs",
    "font-finder/src",
    "font-ligatures/src",
    // node-pty/src and node-addon-api stay in prebuild-src:
    // electron-builder's npmRebuild recompiles node-pty after
    // pruning and needs both. They are excluded from the ASAR
    // via build.files negations in package.json instead.
]) {
    await remove(rel);
}
for (const pkg of [
    "@xterm/xterm",
    "@xterm/addon-fit",
    "@xterm/addon-attach",
    "@xterm/addon-webgl",
    "@xterm/addon-ligatures",
]) {
    await remove(`${pkg}/src`);
    await remove(`${pkg}/typings`);
    // Duplicate ESM builds: the renderer loads the UMD .js builds,
    // except addon-ligatures which is ESM-only and dynamic-imported.
    if (pkg !== "@xterm/addon-ligatures") {
        await removeGlob(`${pkg}/lib/*.mjs`, `${pkg} duplicate ESM builds`);
    }
}
await remove("@xterm/xterm/css");
// augmented-ui: ui.html loads augmented-ui.min.css only.
for (const name of [
    "augmented-ui.css",
    "aug-core.min.css",
    "border-inlay-mixins.min.css",
    "region-mixins.min.css",
    "shape-mixins.min.css",
]) {
    await remove(`augmented-ui/${name}`);
}
// macOS icon bundle is dead weight in Linux/Windows packages.
if (process.platform !== "darwin") {
    const icns = path.join(prebuildDir, "assets", "icons", "icon.icns");
    if (fs.existsSync(icns)) {
        removedBytes += Bun.file(icns).size;
        fs.rmSync(icns, { force: true });
        console.log("pruned assets/icons/icon.icns (non-macOS)");
    }
}
// The lockfile served its purpose at install time; do not ship it.
const lockfile = path.join(prebuildDir, "bun.lock");
if (fs.existsSync(lockfile)) {
    removedBytes += Bun.file(lockfile).size;
    fs.rmSync(lockfile, { force: true });
    console.log("pruned bun.lock");
}
const keepPrebuild = `${process.platform}-${process.arch}`;
const prebuildsDir = path.join(root, "node-pty", "prebuilds");
if (fs.existsSync(prebuildsDir)) {
    for (const name of fs.readdirSync(prebuildsDir)) {
        if (name !== keepPrebuild) await remove(path.join("node-pty", "prebuilds", name));
    }
} // else no prebuilds dir: electron-rebuild output is what ships.

console.log(`prune-prebuild: removed ${(removedBytes / 1048576).toFixed(1)} MiB`);
