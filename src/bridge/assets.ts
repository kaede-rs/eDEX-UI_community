// Assets namespace of the window.edex bridge: themes, keyboard
// layouts, boot log, file icons. (grid.json is fetched by the
// renderer from its own view staging, not over RPC.)
import * as fs from "node:fs";
import * as path from "node:path";
import { invoke } from "./context.js";
import type { BridgeContext } from "./context.js";

export function registerAssetsBridge(ctx: BridgeContext): void {
    const { mirrorReady, requireName, readJsonFile, reject, loadFileIcons } = ctx;
    const { themesDir, kblayoutsDir, assetsDir } = ctx.paths;
    // assets
    // Theme/keyboard reads await the deferred asset mirror so a
    // fresh install cannot race it; after the first boot
    // the promise is already resolved and this costs nothing.
    invoke("assets", "listThemes", async () => {
        await mirrorReady;
        return fs
            .readdirSync(themesDir)
            .filter((f) => f.endsWith(".json"))
            .map((f) => f.replace(/\.json$/, ""));
    });
    invoke("assets", "listKeyboards", async () => {
        await mirrorReady;
        return fs
            .readdirSync(kblayoutsDir)
            .filter((f) => f.endsWith(".json"))
            .map((f) => f.replace(/\.json$/, ""));
    });
    invoke("assets", "getTheme", async (name) => {
        const themeName = requireName(name, "theme name");
        await mirrorReady;
        return readJsonFile(path.join(themesDir, `${themeName}.json`));
    });
    invoke("assets", "getKeyboardLayout", async (name) => {
        const layoutName = requireName(name, "keyboard layout name");
        await mirrorReady;
        return readJsonFile(path.join(kblayoutsDir, `${layoutName}.json`));
    });
    invoke("assets", "getBootLog", () =>
        fs.readFileSync(path.join(assetsDir, "misc", "boot_log.txt"), "utf-8").split("\n")
    );
    // No display_name.txt exists: the display name comes from settings.username
    // or the `username` package (see _renderer.js getDisplayName). Main owns
    // the package call; the renderer checks settings.username first.
    invoke("assets", "getDisplayName", async () => {
        try {
            // username 7 is ESM-only with named exports only (no default
            // export): `username`, not the 5.x default call.
            const { username } = await import("username");
            return await username();
        } catch {
            return null;
        }
    });
    // Icon subset by name: the full file-icons.json is 3.1MB /
    // 1664 icons, and structured clone copies it on every IPC
    // call. The renderer asks only for the fixed UI icons plus
    // the names matchIcons returned for the current listing.
    invoke("assets", "getIcons", (names) => {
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
    invoke("assets", "matchIcons", (names) => {
        if (!Array.isArray(names) || names.length > 10000) reject("names must be an array of at most 10000 entries");
        loadFileIcons();
        return (names as unknown[]).map((n) => {
            if (typeof n !== "string" || n.length > 512) reject("icon names must be strings of at most 512 characters");
            return ctx.matchIcon(n as string);
        });
    });
}

export const registerAssets = registerAssetsBridge;
