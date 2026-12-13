// Settings namespace of the window.edex bridge: settings/shortcuts/
// window-state reads and the validated, confirmation-gated save.
import * as path from "node:path";
import { safeParseSettings } from "../lib/settingsSchema.js";
import { settingsChangeConfirmation } from "../lib/confirmPolicy.js";
import { deleteGeoDb } from "../lib/geoDbDownload.js";
import { createShortcutsCapper } from "../lib/shortcutsPolicy.js";
import type { BridgeContext } from "./context.js";

export function registerSettings(ctx: BridgeContext): void {
    const {
        ipc,
        handle,
        readSettingsSync,
        validateSettingsSemantics,
        confirmInMain,
        reject,
        readJsonFile,
        settingsFile,
        shortcutsFile,
        lastWindowStateFile,
        writeFileAtomicSync,
        signale,
        userDataDir,
    } = ctx;
    // settings
    // Strict validation (§2.2) lives in the valibot schema in
    // lib/settingsSchema.ts (pure, unit-tested against the
    // hand-written validator it replaced, same messages); here it
    // is only wired to the signale.warn + reject behaviour the
    // bridge rules require. The raw settings object is saved as
    // sent, not the schema's normalized output.
    handle(ipc, "edex:settings:getSettings", () => readSettingsSync());
    handle(ipc, "edex:settings:saveSettings", async (e, settings) => {
        try {
            const parsed = safeParseSettings(settings);
            if (!parsed.success) throw new Error(parsed.issues[0].message);
            await validateSettingsSemantics(settings);
        } catch (err) {
            reject((err as Error).message);
        }
        if (JSON.stringify(settings).length > 256 * 1024) reject("settings payload too large");
        let onDisk: unknown;
        try {
            onDisk = readJsonFile(settingsFile);
        } catch {
            onDisk = null;
        }
        const confirmation = settingsChangeConfirmation(onDisk, settings);
        if (
            confirmation &&
            !(await confirmInMain(
                "Allow shell settings change?",
                `The UI requested a change to: ${confirmation.reason}. This takes effect at the next launch.\n\n${confirmation.detail}`
            ))
        ) {
            reject("settings save cancelled by user");
        }
        writeFileAtomicSync(settingsFile, JSON.stringify(settings, null, 4));
        // Removing the MaxMind credentials deletes the downloaded
        // database with them (GeoLite EULA lifecycle, Phase 16):
        // without the user's own license there is nothing to
        // refresh it under. Best-effort; the save already landed.
        const previous = onDisk as Record<string, unknown> | null;
        const next = settings as Record<string, unknown>;
        const hadCredentials = previous && (previous.maxmindAccountId || previous.maxmindLicenseKey);
        const hasCredentials = next.maxmindAccountId && next.maxmindLicenseKey;
        if (hadCredentials && !hasCredentials) {
            deleteGeoDb(path.join(userDataDir, "geoIPcache")).catch((err) =>
                signale.warn(`Could not delete GeoIP database after credential removal: ${(err as Error).message}`)
            );
        }
        return true;
    });
    // Truncate here too (warn once): the renderer keeps this
    // list and re-sends it to registerAll on every focus, so it
    // should never hold more than the cap in the first place.
    const capShortcuts = createShortcutsCapper((message) => signale.warn(message));
    handle(ipc, "edex:settings:getShortcuts", () => {
        try {
            const shortcuts = readJsonFile(shortcutsFile);
            return Array.isArray(shortcuts) ? capShortcuts(shortcuts) : [];
        } catch (err) {
            signale.warn(`Could not read shortcuts file, using none: ${(err as Error).message}`);
            return [];
        }
    });
    handle(ipc, "edex:settings:getWindowState", () => {
        try {
            const state = readJsonFile(lastWindowStateFile) as { useFullscreen?: unknown } | null;
            return state && typeof state.useFullscreen === "boolean" ? state : { useFullscreen: true };
        } catch (err) {
            signale.warn(`Could not read window state file, using defaults: ${(err as Error).message}`);
            return { useFullscreen: true };
        }
    });
}

// Theme/keyboard hotswitch overrides. Registered with the
// other handlers at boot because the renderer reads them
// during its own boot; the values live here, not in _boot.
export function registerSettingsOverrides(ctx: BridgeContext): void {
    const { ipc, handle, requireName } = ctx;
    // Backend support for theme and keyboard hotswitch (bridge: settings
    // namespace; the old ipc.on/send channels are gone with the flip).
    let themeOverride: string | null = null;
    let kbOverride: string | null = null;
    handle(ipc, "edex:settings:getThemeOverride", () => themeOverride);
    handle(ipc, "edex:settings:getKbOverride", () => kbOverride);
    handle(ipc, "edex:settings:setThemeOverride", (e, name) => {
        themeOverride = name === null ? null : requireName(name, "theme override name");
        return true;
    });
    handle(ipc, "edex:settings:setKbOverride", (e, name) => {
        kbOverride = name === null ? null : requireName(name, "keyboard override name");
        return true;
    });
}
