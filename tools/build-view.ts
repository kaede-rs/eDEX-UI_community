// View bundling for Electrobun: Bun.build + Svelte, no Vite.
// Output staging dir (default build/view/) is what electrobun
// build.copy maps into views/mainview/. Layout mirrors src/ so the
// renderer's lazy-load paths keep working unchanged:
//   index.html            generated, same CSS link order as ui.html
//   main.js (+ chunks)    bundled renderer entry (Svelte plugin)
//   assets/<subset>       copied byte-identical, only what the
//                         renderer loads by path (see ASSET_COPIES);
//                         main-only assets (themes, kb_layouts,
//                         fonts, icons, boot log) ship once, in
//                         the main-process copy (electrobun.config)
//   node_modules/**       only the browser libs the renderer loads
//                         by path at runtime (see LIB_COPIES)
//
// Lib handling (decided from current usage, lazy behavior kept):
// - xterm + attach/fit/webgl addons, howler, smoothie: UMD builds
//   loaded lazily via loadScriptOnce() setting window globals.
//   Copied unprocessed; bundling them would move parse cost in
//   front of first paint and break the globals contract.
// - addon-ligatures, pdfjs-dist: ESM dynamic import() by path.
//   Copied (pdfjs: legacy build + cmaps + standard_fonts only).
//   cmaps/standard_fonts ship whole (~2.5MB): pdf.js picks the
//   cmap/font file per document at runtime from the full set, and
//   which subsets a user's PDFs need is unknowable at build time;
//   pruning would silently break CJK/legacy-encoding PDFs in
//   DocReader. Accepted size cost, lazy-loaded only on PDF open.
// - augmented-ui: CSS only, copied; link order in index.html.
// - encom-globe vendor bundle: copied UNPROCESSED. Minifying it
//   with Bun.build external:["*"] turned its internal require()
//   into an undefined __require shim (the v3.0.2 runtime error).
// - Everything else renderer-side is bundled from the entry.
import fs from "node:fs";
import path from "node:path";
import { sveltePlugin } from "./svelte-plugin.ts";

const root = path.join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
};
const dev = args.includes("--dev");
const entry = path.resolve(root, flag("--entry") ?? process.env.EDEX_VIEW_ENTRY ?? "src/renderer/main.ts");
const outdir = path.resolve(root, flag("--out") ?? "build/view");
const srcDir = path.join(root, "src");
// Renderer deps live in src/package.json; root node_modules is the
// fallback once manifests merge.
const nmRoots = [path.join(srcDir, "node_modules"), path.join(root, "node_modules")];

// [package-relative source, staging-relative dest] — dest keeps the
// exact node_modules/... paths renderer code loads by string.
const LIB_COPIES: Array<[string, string]> = [
    ["@xterm/xterm/lib/xterm.js", "node_modules/@xterm/xterm/lib/xterm.js"],
    ["@xterm/addon-attach/lib/addon-attach.js", "node_modules/@xterm/addon-attach/lib/addon-attach.js"],
    ["@xterm/addon-fit/lib/addon-fit.js", "node_modules/@xterm/addon-fit/lib/addon-fit.js"],
    ["@xterm/addon-webgl/lib/addon-webgl.js", "node_modules/@xterm/addon-webgl/lib/addon-webgl.js"],
    ["@xterm/addon-ligatures/lib/addon-ligatures.mjs", "node_modules/@xterm/addon-ligatures/lib/addon-ligatures.mjs"],
    ["howler/dist/howler.js", "node_modules/howler/dist/howler.js"],
    ["smoothie/smoothie.js", "node_modules/smoothie/smoothie.js"],
    ["augmented-ui/augmented-ui.min.css", "node_modules/augmented-ui/augmented-ui.min.css"],
    ["pdfjs-dist/legacy/build/pdf.min.mjs", "node_modules/pdfjs-dist/legacy/build/pdf.min.mjs"],
    ["pdfjs-dist/legacy/build/pdf.worker.min.mjs", "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs"],
    ["pdfjs-dist/cmaps", "node_modules/pdfjs-dist/cmaps"],
    ["pdfjs-dist/standard_fonts", "node_modules/pdfjs-dist/standard_fonts"],
];

// CSP for the views:// origin. 'self' plus the explicit views:
// scheme (custom-scheme 'self' matching varies by engine; views:
// covers it, and views:// only serves this app's bundled files).
// Loopback ws = terminal sockets; loopback http = main-process side
// channel for file bytes/media/user fonts that file: used to serve.
// No unsafe-inline/eval for scripts; style keeps unsafe-inline for
// inline style attributes + the generated theme <style> element.
const CSP = [
    "default-src 'none'",
    "script-src 'self' views:",
    "style-src 'self' views: 'unsafe-inline'",
    "img-src 'self' views: data: http://127.0.0.1:*",
    "media-src 'self' views: http://127.0.0.1:*",
    "font-src 'self' views: data: http://127.0.0.1:*",
    "connect-src 'self' views: ws://127.0.0.1:* http://127.0.0.1:*",
    "worker-src 'self' views: blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
].join("; ");

// Same stylesheet order as src/ui.html (cascade is visual contract).
// Panel CSS stays lazy: renderer appends those links at boot.
function indexHtml(): string {
    return `<!doctype html>
<html>
    <head>
        <meta charset="utf-8" />
        <meta http-equiv="Content-Security-Policy" content="${CSP}" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>eDEX-UI</title>
        <link rel="stylesheet" href="node_modules/augmented-ui/augmented-ui.min.css" />
        <link rel="stylesheet" href="assets/css/main.css" />
        <link rel="stylesheet" href="assets/css/modal.css" />
        <link rel="stylesheet" href="assets/css/boot_screen.css" />
        <link rel="stylesheet" href="assets/css/main_shell.css" />
        <link rel="stylesheet" href="assets/css/extra_ratios.css" />
    </head>
    <body class="solidBackground">
        <script type="module" src="main.js"></script>
    </body>
</html>
`;
}

let copiedBytes = 0;
let copiedFiles = 0;
function copyTree(from: string, to: string): void {
    const stat = fs.statSync(from);
    if (stat.isDirectory()) {
        fs.mkdirSync(to, { recursive: true });
        for (const name of fs.readdirSync(from)) copyTree(path.join(from, name), path.join(to, name));
    } else {
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(from, to);
        copiedBytes += stat.size;
        copiedFiles++;
    }
}

async function main(): Promise<void> {
    if (!fs.existsSync(entry)) {
        throw new Error(
            `view entry not found: ${path.relative(root, entry)}\n` +
                "Expected src/renderer/main.ts (renderer migration) or pass --entry <path> / EDEX_VIEW_ENTRY."
        );
    }
    fs.rmSync(outdir, { recursive: true, force: true });
    fs.mkdirSync(outdir, { recursive: true });

    const result = await Bun.build({
        entrypoints: [entry],
        outdir,
        target: "browser",
        format: "esm",
        splitting: true,
        minify: !dev,
        sourcemap: "none",
        naming: { entry: "main.js", chunk: "[name]-[hash].js" },
        // Runtime-copied libs (LIB_COPIES) dynamic-imported by
        // path from the bundle root: pdfjs, addon-ligatures.
        external: ["./node_modules/*"],
        plugins: [
            sveltePlugin({ dev }),
            {
                // electrobun/view resolves from the Hutch-projected
                // SDK (.hutch/devkit, `hutch electrobun sync`), not
                // node_modules: the npm package is only a bootstrap.
                name: "electrobun-sdk",
                setup(build) {
                    build.onResolve({ filter: /^electrobun\/view$/ }, () => ({
                        path: path.join(root, ".hutch", "devkit", "api", "browser", "index.ts"),
                    }));
                },
            },
        ],
    });
    if (!result.success) {
        for (const log of result.logs) console.error(log);
        throw new Error("Bun.build failed: view");
    }
    for (const out of result.outputs) {
        console.log(`bundle: ${path.basename(out.path)} ${(out.size / 1024).toFixed(1)} KiB`);
    }

    // Assets byte-identical: CSS must not go through Bun's CSS
    // pipeline (lightningcss re-serializes: declaration reorder,
    // value normalization), vendor must not be minified (__require).
    // Subset only: everything else under src/assets is read by the
    // main process (themes/kb_layouts/fonts mirror, file-icons,
    // boot log) and ships in electrobun.config's main copy;
    // duplicating it here cost ~6MB. Renderer path loads are:
    // css/* (index.html + PANEL_CSS), audio/* (audiofx),
    // vendor/encom-globe.js (LocationGlobe), misc/grid.json
    // (LocationGlobe fetch). Keep this list in sync with those.
    const ASSET_COPIES = ["css", "audio", "vendor/encom-globe.js", "misc/grid.json"];
    for (const rel of ASSET_COPIES) {
        copyTree(path.join(srcDir, "assets", rel), path.join(outdir, "assets", rel));
    }

    const missing: string[] = [];
    for (const [src, dest] of LIB_COPIES) {
        const found = nmRoots.map((nm) => path.join(nm, src)).find((p) => fs.existsSync(p));
        if (found) copyTree(found, path.join(outdir, dest));
        else missing.push(src);
    }
    if (missing.length > 0) {
        console.warn(
            `warning: ${missing.length} renderer lib path(s) not found (run bun install in src/):\n  ` +
                missing.join("\n  ")
        );
    }

    fs.writeFileSync(path.join(outdir, "index.html"), indexHtml());
    console.log(
        `copied: ${copiedFiles} files, ${(copiedBytes / 1024 / 1024).toFixed(2)} MiB -> ${path.relative(root, outdir)}/`
    );
}

await main();
