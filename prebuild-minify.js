// Prebuild emit + minify for prebuild-src/ (the rsync copy of src/).
// Run with Bun: `bun prebuild-minify.js`. Replaces terser / clean-css /
// node-json-minify.
//
// Layout is preserved 1:1: every source file emits to the same relative
// path with a .js extension, so ui.html script tags, lazy
// loadScriptOnce() paths and relative import specifiers ("./x.js")
// keep working unchanged. Nothing is bundled across files: relative and
// bare imports stay external, so shared state is never duplicated.
//
// Categories:
// - Main ESM (bridge/, lib/ except the dual libs below, _boot /
//   _multithread / _siWorker, classes/terminalServer.class.ts) and the
//   renderer entry _renderer.ts: Bun.build format=esm, full minify.
//   Export names and window publications are preserved; only locals
//   are mangled (keepNames keeps class/function .name for stack traces).
// - Renderer classic (classes/ except terminalServer, renderer/,
//   settingsEditor.ts, and the 8 dual libs ui.html loads): Bun.build
//   format=iife, full minify + keepNames. These files publish window.*
//   shims and are loaded as classic <script> / loadScriptOnce() in the
//   exact order ui.html lists them. IIFE emit is what makes that
//   possible for ESM sources without type="module" defer reordering
//   execution after _renderer (see ui.html). They must not gain value
//   imports: an external import inside an IIFE becomes a require()
//   shim that throws in the sandboxed renderer, so this script fails
//   loudly instead. Reclassify the file (or finish the module flip)
//   when that happens.
// - preload.ts: Bun.build format=cjs, electron external, emitted as
//   preload.cjs (sandboxed preloads cannot be ESM). The committed
//   src/preload.cjs is the dev copy (`bun run build:preload`); the
//   prebuild copy is regenerated here, minified.
// - Remaining classic .js/.cjs (terminal/filesystem/keyboard classes,
//   validateSettings, sysinfoPolicy, ...): Bun.Transpiler whitespace +
//   syntax minify, identifiers unmangled, in place. Bun.build cannot
//   be used here: it tree-shakes unreferenced top-level declarations
//   (measured: `function _delay` dropped from _renderer.js) and turns
//   let into var, but classic top-level names are the cross-file API
//   other scripts resolve as bare globals.
// - assets/vendor/*.js: self-contained bundles, Bun.build iife + full
//   minify (encom-globe: 500KB vs terser 488KB).
// - CSS: Bun.build minify (41.6KB vs clean-css 41.4KB total).
// - *icons.json only: JSON.parse + stringify (byte-identical size to
//   node-json-minify). Other JSON (themes, keyboards) stays readable.
// - file-icons-match.js: untouched (see #446).
// Emitted .ts sources and .d.ts files are deleted from prebuild-src.
//
// EDEX_DEV_EMIT=1 (dev-start.js, `bun run start`): same layout-
// preserving emit with minification off and classic/vendor/CSS/JSON
// files left untouched, so dev stack traces stay readable.
import fs from "node:fs";
import path from "node:path";

const dev = process.env.EDEX_DEV_EMIT === "1";
const root = path.join(import.meta.dirname, "prebuild-src");
const rel = (p) => path.relative(root, p).split(path.sep).join("/");

// lib files ui.html loads as classic scripts (window.* shims). The rest
// of lib/ is main-process ESM. If main ever needs to import one of
// these, it must move to the module side of the ui.html flip first:
// the IIFE emit has no exports.
const DUAL_LIBS = new Set([
    "lib/generateId.ts",
    "lib/formatBytes.ts",
    "lib/terminalFontSize.ts",
    "lib/terminalFit.ts",
    "lib/shellQuote.ts",
    "lib/pasteSanitize.ts",
    "lib/pollWhileVisible.ts",
    "lib/fsRowDiff.ts",
]);

function isRendererClassic(r) {
    return (
        DUAL_LIBS.has(r) ||
        r === "settingsEditor.ts" ||
        r.startsWith("renderer/") ||
        (r.startsWith("classes/") && r !== "classes/terminalServer.class.ts")
    );
}

async function glob(pattern) {
    const out = [];
    for await (const p of new Bun.Glob(pattern).scan({ cwd: root, absolute: true })) {
        if (!rel(p).split("/").includes("node_modules")) out.push(p);
    }
    return out.sort();
}

async function buildOrThrow(label, options) {
    const result = await Bun.build(options);
    if (!result.success) {
        for (const log of result.logs) console.error(log);
        throw new Error(`Bun.build failed: ${label}`);
    }
    const bytes = result.outputs.reduce((sum, o) => sum + o.size, 0);
    console.log(`${label}: ${result.outputs.length} files, ${(bytes / 1024).toFixed(1)} KiB`);
    return result;
}

const tsFiles = (await glob("**/*.ts")).filter((p) => !p.endsWith(".d.ts"));
const dtsFiles = await glob("**/*.d.ts");
const classicFiles = [...(await glob("**/*.js")), ...(await glob("**/*.cjs"))];
const cssFiles = await glob("**/*.css");
const iconsJson = (await glob("**/*icons.json"))[0];

const preloadTs = tsFiles.filter((p) => rel(p) === "preload.ts");
const rendererTs = tsFiles.filter((p) => isRendererClassic(rel(p)));
const mainTs = tsFiles.filter((p) => rel(p) !== "preload.ts" && !isRendererClassic(rel(p)));

// Renderer-classic files must stay import-free (type-only imports are
// erased and fine). Fail before emitting a require() shim.
for (const p of rendererTs) {
    const source = await Bun.file(p).text();
    if (/^\s*import\s+(?!type\b)[^;]*from\s/m.test(source) || /^\s*import\s*["']/m.test(source)) {
        throw new Error(
            `${rel(p)} gained a value import but is emitted as a classic IIFE script; ` +
                "reclassify it in prebuild-minify.js or finish the ui.html module flip"
        );
    }
}

if (mainTs.length > 0) {
    await buildOrThrow("main+renderer-entry ESM", {
        entrypoints: mainTs,
        outdir: root,
        root,
        format: "esm",
        target: "node",
        external: ["*"],
        minify: !dev,
        keepNames: true,
        naming: "[dir]/[name].js",
    });
}

if (rendererTs.length > 0) {
    await buildOrThrow("renderer classic IIFE", {
        entrypoints: rendererTs,
        outdir: root,
        root,
        format: "iife",
        target: "browser",
        external: ["*"],
        minify: !dev,
        keepNames: true,
        naming: "[dir]/[name].js",
    });
}

if (preloadTs.length > 0) {
    await buildOrThrow("preload CJS", {
        entrypoints: preloadTs,
        outdir: root,
        root,
        format: "cjs",
        target: "node",
        external: ["electron"],
        minify: dev ? false : { whitespace: true, syntax: true, identifiers: false },
        banner: "// Generated from src/preload.ts by prebuild-minify.js (Bun.build, --format cjs --external electron). Do not edit; sandboxed preloads cannot be ESM.",
        naming: "[dir]/[name].cjs",
    });
}

// Classic leftovers: transpile-minify in place, identifiers unmangled.
// Skip a .js whose .ts sibling was just emitted over it, the generated
// preload.cjs (regenerated above), vendor bundles (built below) and
// file-icons-match.js (#446).
const tsStems = new Set(tsFiles.map((p) => p.replace(/\.ts$/, "")));
const transpiler = new Bun.Transpiler({ loader: "js", minifyWhitespace: true, minifySyntax: true });
let classicBytes = 0;
let classicCount = 0;
for (const p of dev ? [] : classicFiles) {
    const r = rel(p);
    if (r.endsWith("file-icons-match.js") || r.startsWith("assets/vendor/")) continue;
    if (preloadTs.length > 0 && r === "preload.cjs") continue;
    if (p.endsWith(".js") && tsStems.has(p.replace(/\.js$/, ""))) continue;
    const code = String(transpiler.transformSync(await Bun.file(p).text()));
    await Bun.write(p, code);
    classicBytes += code.length;
    classicCount++;
}
console.log(`classic transpiler: ${classicCount} files, ${(classicBytes / 1024).toFixed(1)} KiB`);

const vendorFiles = classicFiles.filter((p) => rel(p).startsWith("assets/vendor/") && p.endsWith(".js"));
if (!dev && vendorFiles.length > 0) {
    await buildOrThrow("vendor IIFE", {
        entrypoints: vendorFiles,
        outdir: root,
        root,
        format: "iife",
        target: "browser",
        external: ["*"],
        minify: true,
        naming: "[dir]/[name].js",
    });
}

if (!dev && cssFiles.length > 0) {
    await buildOrThrow("css", {
        entrypoints: cssFiles,
        outdir: root,
        root,
        minify: true,
        naming: "[dir]/[name].[ext]",
    });
}

if (!dev && iconsJson) {
    const minified = JSON.stringify(JSON.parse(await Bun.file(iconsJson).text()));
    await Bun.write(iconsJson, minified);
    console.log(`${rel(iconsJson)}: ${(minified.length / 1024).toFixed(1)} KiB`);
}

// Sources do not ship: emitted .js/.cjs replace them.
for (const p of [...tsFiles, ...dtsFiles]) fs.rmSync(p, { force: true });
console.log(`removed ${tsFiles.length} .ts + ${dtsFiles.length} .d.ts sources from prebuild-src`);
