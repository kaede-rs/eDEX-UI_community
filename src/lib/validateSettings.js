// Pure settings / window-state validation for the edex.settings bridge
// (§2.2). Throws a plain Error on the first violation; the caller
// (_boot.js) logs via signale.warn and rethrows, so the invoke rejects.
// Strict by design: known keys only, each with the expected type —
// unknown keys are rejected, not stripped, so a typo'd key fails loudly
// instead of silently vanishing.
//
// Key set = the defaults _boot.js writes + every key writeSettingsFile
// builds + the runtime-only argv overrides (nointroOverride,
// nocursorOverride — harmless to persist, argv overwrites them each boot).
// Two reality checks against the design table: `env` is accepted as a
// string OR an object of string→string (the settings editor writes the
// raw text-input value, i.e. a string — rejecting it would break Save),
// and `iface` is accepted as a string OR false (netstat sets it to false
// when its custom interface is not found).
const SETTINGS_TYPES = {
    shell: "string",
    shellArgs: "string",
    cwd: "string",
    env: "env",
    username: "string",
    keyboard: "string",
    theme: "string",
    termFontSize: "number",
    audio: "boolean",
    audioVolume: "audioVolume",
    disableFeedbackAudio: "boolean",
    pingAddr: "string",
    clockHours: "number",
    port: "port",
    monitor: "number",
    nointro: "boolean",
    nocursor: "boolean",
    nointroOverride: "boolean",
    nocursorOverride: "boolean",
    iface: "iface",
    allowWindowed: "boolean",
    forceFullscreen: "boolean",
    keepGeometry: "boolean",
    excludeThreadsFromToplist: "boolean",
    hideDotfiles: "boolean",
    fsListView: "boolean",
    experimentalGlobeFeatures: "boolean",
    experimentalFeatures: "boolean",
};

function validateSettings(settings) {
    if (typeof settings !== "object" || settings === null || Array.isArray(settings)) {
        throw new Error("settings must be an object");
    }
    for (const [key, value] of Object.entries(settings)) {
        const kind = SETTINGS_TYPES[key];
        if (kind === undefined) throw new Error(`unknown settings key: ${key}`);
        switch (kind) {
            case "string":
                if (typeof value !== "string") throw new Error(`settings.${key} must be a string`);
                break;
            case "number":
                if (typeof value !== "number" || !Number.isFinite(value)) {
                    throw new Error(`settings.${key} must be a finite number`);
                }
                break;
            case "boolean":
                if (typeof value !== "boolean") throw new Error(`settings.${key} must be a boolean`);
                break;
            case "port":
                if (!Number.isInteger(value) || value < 1 || value > 65535) {
                    throw new Error("settings.port must be an integer 1-65535");
                }
                break;
            case "audioVolume":
                if (typeof value !== "number" || value < 0 || value > 1) {
                    throw new Error("settings.audioVolume must be a number 0-1");
                }
                break;
            case "env":
                if (typeof value === "string") break;
                if (
                    typeof value === "object" &&
                    value !== null &&
                    Object.values(value).every((v) => typeof v === "string")
                ) {
                    break;
                }
                throw new Error("settings.env must be a string or an object of string→string");
            case "iface":
                if (typeof value !== "string" && value !== false) {
                    throw new Error("settings.iface must be a string or false");
                }
                break;
            default:
                throw new Error(`unknown settings key: ${key}`);
        }
    }
}

function validateWindowState(state) {
    if (typeof state !== "object" || state === null || Array.isArray(state)) {
        throw new Error("window state must be an object");
    }
    if (typeof state.useFullscreen !== "boolean") {
        throw new Error("window state.useFullscreen must be a boolean");
    }
    for (const key of Object.keys(state)) {
        if (key !== "useFullscreen") throw new Error(`unknown window state key: ${key}`);
    }
}

module.exports = { validateSettings, validateWindowState };
