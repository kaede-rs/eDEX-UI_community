// Assets namespace of the window.edex bridge: themes, keyboard
// layouts, boot log, bundled-asset allowlist, file icons, grid data.
import * as fs from "node:fs";
import * as path from "node:path";
import type { BridgeContext } from "./context.js";

export function registerAssets(ctx: BridgeContext): void {
    const {
        ipc,
        handle,
        mirrorReady,
        themesDir,
        kblayoutsDir,
        srcDir,
        requireName,
        readJsonFile,
        reject,
        loadFileIcons,
    } = ctx;
    // assets
    // Theme/keyboard reads await the deferred asset mirror (Phase
    // 12b) so a fresh install cannot race it; after the first boot
    // the promise is already resolved and this costs nothing.
    handle(ipc, "edex:assets:listThemes", async () => {
        await mirrorReady;
        return fs
            .readdirSync(themesDir)
            .filter((f) => f.endsWith(".json"))
            .map((f) => f.replace(".json", ""));
    });
    handle(ipc, "edex:assets:listKeyboards", async () => {
        await mirrorReady;
        return fs
            .readdirSync(kblayoutsDir)
            .filter((f) => f.endsWith(".json"))
            .map((f) => f.replace(".json", ""));
    });
    handle(ipc, "edex:assets:getTheme", async (e, name) => {
        const themeName = requireName(name, "theme name");
        await mirrorReady;
        return readJsonFile(path.join(themesDir, `${themeName}.json`));
    });
    handle(ipc, "edex:assets:getKeyboardLayout", async (e, name) => {
        const layoutName = requireName(name, "keyboard layout name");
        await mirrorReady;
        return readJsonFile(path.join(kblayoutsDir, `${layoutName}.json`));
    });
    handle(ipc, "edex:assets:getBootLog", () =>
        fs.readFileSync(path.join(srcDir, "assets", "misc", "boot_log.txt"), "utf-8").split("\n")
    );
    // No display_name.txt exists: the display name comes from settings.username
    // or the `username` package (see _renderer.js getDisplayName). Main owns
    // the package call; the renderer checks settings.username first.
    handle(ipc, "edex:assets:getDisplayName", async () => {
        try {
            // username 7 is ESM-only with named exports only (no default
            // export): `username`, not the 5.x default call.
            const { username } = await import("username");
            return await username();
        } catch {
            return null;
        }
    });
    handle(ipc, "edex:assets:readBundledAsset", (e, relPath) => {
        // Allowlist only (§2.3): bundled assets under misc/vendor/icons, one
        // level deep, no "..", no absolute paths.
        if (typeof relPath !== "string" || !/^assets\/(misc|vendor|icons)\/[A-Za-z0-9._-]+$/.test(relPath)) {
            reject("invalid asset path");
        }
        return fs.readFileSync(path.join(srcDir, relPath as string), "utf-8");
    });
    // Icon subset by name: the full file-icons.json is 3.1MB /
    // 1664 icons, and structured clone copies it on every IPC
    // call. The renderer asks only for the fixed UI icons plus
    // the names matchIcons returned for the current listing.
    handle(ipc, "edex:assets:getIcons", (e, names) => {
        if (!Array.isArray(names) || names.length > 2048) reject("names must be an array of at most 2048 entries");
        const all = loadFileIcons();
        const subset: Record<string, unknown> = {};
        for (const name of names as unknown[]) {
            if (typeof name !== "string" || name.length > 128) {
                reject("icon names must be strings of at most 128 characters");
            }
            if (Object.hasOwn(all, name as string)) subset[name as string] = all[name as string];
        }
        return subset;
    });
    // grid.json (1.8MB) parsed once in main and sent as an object via
    // structured clone; renderer no longer JSON.parses a 1.8MB string.
    let gridDataCache: unknown = null;
    handle(ipc, "edex:assets:getGridData", () => {
        if (!gridDataCache) {
            gridDataCache = JSON.parse(fs.readFileSync(path.join(srcDir, "assets/misc/grid.json"), "utf-8"));
        }
        return gridDataCache;
    });
    handle(ipc, "edex:assets:matchIcons", (e, names) => {
        if (!Array.isArray(names) || names.length > 10000) reject("names must be an array of at most 10000 entries");
        loadFileIcons();
        return (names as unknown[]).map((n) => {
            if (typeof n !== "string" || n.length > 512) reject("icon names must be strings of at most 512 characters");
            return ctx.matchIcon(n as string);
        });
    });
}
