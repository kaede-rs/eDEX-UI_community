#!/usr/bin/env bun
// Electrobun postBuild: drop the CEF resource duplicates.
//
// The bundled-CEF layout ships every CEF resource twice: once in
// bin/ (where the helper executables live, and where CEF actually
// loads resources.pak / icudtl.dat / locales from) and once in
// bin/cef/ (the download staging dir, kept for the .cef-complete
// marker and the libcef.so symlink target). The cef/ copies of
// the resource files (~85MB: locales 50M, resources.pak 24M,
// icudtl.dat 11M, chrome paks, v8 snapshot) are never read at
// runtime — verified by launching a pruned dev build to
// Connected under Xvfb, and by the stable install check.
//
// Only files whose bin/ counterpart exists with identical size
// are removed, so a future Electrobun layout change degrades to
// a no-op instead of a broken bundle. .cef-complete and the .so
// files (symlink targets) always stay.
import * as fs from "node:fs";
import * as path from "node:path";

const DUPLICATES = [
    "locales",
    "resources.pak",
    "icudtl.dat",
    "chrome_100_percent.pak",
    "chrome_200_percent.pak",
    "v8_context_snapshot.bin",
    "chrome-sandbox",
    "vk_swiftshader_icd.json",
];

function treeSize(target: string): number {
    const stat = fs.statSync(target);
    if (!stat.isDirectory()) return stat.size;
    let total = 0;
    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
        total += treeSize(path.join(target, entry.name));
    }
    return total;
}

function pruneBinDir(binDir: string): number {
    const cefDir = path.join(binDir, "cef");
    if (!fs.existsSync(path.join(cefDir, ".cef-complete"))) return 0;
    let removed = 0;
    for (const name of DUPLICATES) {
        const staged = path.join(cefDir, name);
        const live = path.join(binDir, name);
        if (!fs.existsSync(staged) || !fs.existsSync(live)) continue;
        const stagedSize = treeSize(staged);
        if (stagedSize !== treeSize(live)) {
            console.log(`prune-cef: keeping cef/${name} (size differs from bin/${name})`);
            continue;
        }
        fs.rmSync(staged, { recursive: true, force: true });
        removed += stagedSize;
        console.log(`prune-cef: removed cef/${name} (${(stagedSize / 1048576).toFixed(1)}MiB duplicate)`);
    }
    return removed;
}

// build-output/<env>-<platform>-<arch>/<App>/bin — scan rather
// than assume the exact env/platform spelling.
const buildOutput = path.join(process.cwd(), "build-output");
let totalRemoved = 0;
if (fs.existsSync(buildOutput)) {
    for (const envDir of fs.readdirSync(buildOutput, { withFileTypes: true })) {
        if (!envDir.isDirectory()) continue;
        const envPath = path.join(buildOutput, envDir.name);
        for (const appDir of fs.readdirSync(envPath, { withFileTypes: true })) {
            if (!appDir.isDirectory()) continue;
            totalRemoved += pruneBinDir(path.join(envPath, appDir.name, "bin"));
        }
    }
}
console.log(`prune-cef: ${(totalRemoved / 1048576).toFixed(1)}MiB of CEF duplicates removed`);
