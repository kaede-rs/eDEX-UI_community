// Dev launch (`bun run start`): emit src/*.ts into prebuild-src/
// and run Electron there.
//
// Why not emit .js into src/ itself: generated files would pollute
// the source tree (ESLint's src/**/*.js classic block and both
// tsconfigs would pick them up, a blanket .gitignore would hide new
// hand-written classic .js, and a stale emit from a renamed .ts
// could ship). prebuild-src/ is already gitignored and ignored by
// ESLint/Prettier/tsconfig, and it is exactly the layout
// electron-builder packages, so dev runs what ships. The copy is
// ~11MB and the unminified Bun emit is tens of ms, so startup cost
// is negligible next to Electron itself; src/node_modules is
// symlinked in instead of reinstalling (junction, so Windows works
// without admin rights).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import electronPath from "electron";

const root = import.meta.dirname;
const srcDir = path.join(root, "src");
const appDir = path.join(root, "prebuild-src");
const srcModules = path.join(srcDir, "node_modules");

if (!fs.existsSync(srcModules)) {
    console.error(
        "src/node_modules is missing. Install both manifests first:\n" +
            "  bun install --frozen-lockfile\n" +
            "  bun install --cwd src --frozen-lockfile\n" +
            "  cd src && ../node_modules/.bin/electron-rebuild -f -w node-pty && cd .."
    );
    process.exit(1);
}

fs.rmSync(appDir, { recursive: true, force: true });
fs.cpSync(srcDir, appDir, {
    recursive: true,
    filter: (p) => path.basename(p) !== "node_modules",
});

// Same emit as the packaged build, minus minification
// (EDEX_DEV_EMIT=1 in prebuild-minify.js): readable stack traces.
const bun = process.versions.bun ? process.execPath : "bun";
const emit = spawnSync(bun, [path.join(root, "prebuild-minify.js")], {
    cwd: root,
    env: { ...process.env, EDEX_DEV_EMIT: "1" },
    stdio: "inherit",
});
if (emit.status !== 0) process.exit(emit.status ?? 1);

fs.symlinkSync(srcModules, path.join(appDir, "node_modules"), "junction");

const child = spawn(electronPath, [appDir, ...process.argv.slice(2)], { stdio: "inherit" });
child.on("exit", (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    else process.exit(code ?? 0);
});
