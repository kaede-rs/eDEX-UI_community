// Settings namespace of the window.edex bridge: settings/shortcuts/
// window-state reads and the validated, confirmation-gated save.
const { validateSettings } = require("../lib/validateSettings.js");
const { settingsChangeConfirmation } = require("../lib/confirmPolicy.js");

function registerSettings(ctx) {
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
    } = ctx;
    // settings
    // Strict validation (§2.2) lives in lib/validateSettings.js (pure,
    // unit-tested); here it is only wired to the signale.warn + reject
    // behaviour the bridge rules require.
    handle(ipc, "edex:settings:getSettings", () => readSettingsSync());
    handle(ipc, "edex:settings:saveSettings", async (e, settings) => {
        try {
            validateSettings(settings);
            await validateSettingsSemantics(settings);
        } catch (err) {
            reject(err.message);
        }
        if (JSON.stringify(settings).length > 256 * 1024) reject("settings payload too large");
        let onDisk;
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
        writeFileAtomicSync(settingsFile, JSON.stringify(settings, "", 4));
        return true;
    });
    handle(ipc, "edex:settings:getShortcuts", () => {
        try {
            const shortcuts = readJsonFile(shortcutsFile);
            return Array.isArray(shortcuts) ? shortcuts : [];
        } catch (err) {
            signale.warn(`Could not read shortcuts file, using none: ${err.message}`);
            return [];
        }
    });
    handle(ipc, "edex:settings:getWindowState", () => {
        try {
            const state = readJsonFile(lastWindowStateFile);
            return state && typeof state.useFullscreen === "boolean" ? state : { useFullscreen: true };
        } catch (err) {
            signale.warn(`Could not read window state file, using defaults: ${err.message}`);
            return { useFullscreen: true };
        }
    });
}

module.exports = { registerSettings };
