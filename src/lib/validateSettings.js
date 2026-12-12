// Settings/window-state validation for the bridge: known keys only,
// strict types/ranges, unknown keys rejected. Throws on violation.
const NAME_PATTERN = /^[A-Za-z0-9._-]+$/;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HOST_PATTERN = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/;
// IPv6 literal (ping itself already supports IPv6; the settings
// pattern used to reject it). Zone ids are not accepted.
const IPV6_PATTERN = /^[0-9A-Fa-f:]*:[0-9A-Fa-f:.]*$/;
// Loader/interpreter injection keys must never come from settings
// env: they would execute code in the shell (or Electron) at the
// next launch (Phase 11a).
const ENV_DENYLIST = new Set([
    "NODE_OPTIONS",
    "NODE_PATH",
    "ELECTRON_RUN_AS_NODE",
    "PYTHONPATH",
    "PYTHONSTARTUP",
    "PERL5LIB",
    "PERL5OPT",
    "RUBYLIB",
    "RUBYOPT",
    "BASH_ENV",
    "ENV",
    "ZDOTDIR",
    "IFS",
    // Shell/tool command hooks + PATH/HOME hijack (Phase 12a):
    // these run commands or redirect program lookup at next launch.
    "PROMPT_COMMAND",
    "GIT_SSH_COMMAND",
    "GIT_SSH",
    "GIT_ASKPASS",
    "SSH_ASKPASS",
    "LESSOPEN",
    "MANPAGER",
    "PAGER",
    "PATH",
    "HOME",
    // Indirect command/config injection (Phase 16): git config
    // can set core.sshCommand/core.pager, editor/browser/pager
    // hooks run on common commands, shell option files and
    // history/inputrc redirect shell behaviour, CA cert overrides
    // weaken TLS verification for child processes.
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_SYSTEM",
    "GIT_CONFIG_COUNT",
    "EDITOR",
    "VISUAL",
    "BROWSER",
    "GIT_PAGER",
    "SHELLOPTS",
    "BASHOPTS",
    "INPUTRC",
    "HISTFILE",
    "NODE_EXTRA_CA_CERTS",
    "SSL_CERT_FILE",
]);
function isDeniedEnvKey(key) {
    // Case-insensitive: Windows env names are, and a lowercase
    // "path" is never a legitimate distinct variable to set here.
    const upper = key.toUpperCase();
    return (
        ENV_DENYLIST.has(upper) ||
        upper.startsWith("LD_") ||
        upper.startsWith("DYLD_") ||
        upper.startsWith("_DYLD_") ||
        // GIT_CONFIG_KEY_<n>/GIT_CONFIG_VALUE_<n> pairs inject
        // arbitrary git config (incl. core.sshCommand).
        upper.startsWith("GIT_CONFIG_KEY_") ||
        upper.startsWith("GIT_CONFIG_VALUE_")
    );
}

const SETTINGS_TYPES = {
    shell: "string",
    shellArgs: "shellArgs",
    cwd: "string",
    env: "env",
    username: "string",
    keyboard: "name",
    theme: "name",
    termFontSize: "termFontSize",
    audio: "boolean",
    audioVolume: "audioVolume",
    disableFeedbackAudio: "boolean",
    pingAddr: "pingAddr",
    clockHours: "clockHours",
    port: "port",
    monitor: "monitor",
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
    externalIpLookup: "boolean",
    geoIpLookup: "boolean",
    maxmindAccountId: "maxmindAccountId",
    maxmindLicenseKey: "maxmindLicenseKey",
};

const STRING_LIMITS = { shell: 512, cwd: 4096, username: 128, pingAddr: 253, iface: 64 };

function validateEnvObject(env) {
    for (const [key, value] of Object.entries(env)) {
        if (!ENV_KEY_PATTERN.test(key)) {
            throw new Error(`settings.env key is not a valid environment variable name: ${key}`);
        }
        if (isDeniedEnvKey(key)) {
            throw new Error(`settings.env key is not allowed (loader/interpreter injection): ${key}`);
        }
        if (typeof value !== "string" || value.length > 8192) {
            throw new Error(`settings.env.${key} must be a string of at most 8192 characters`);
        }
    }
    if (Object.keys(env).length > 128) throw new Error("settings.env has too many entries");
}

function normalizeEnv(env) {
    if (env === undefined || env === null) return {};
    if (typeof env === "string") {
        const trimmed = env.trim();
        if (trimmed === "") return {};
        let parsed;
        try {
            parsed = JSON.parse(trimmed);
        } catch {
            throw new Error('settings.env string must be empty or a JSON object like {"FOO":"bar"}');
        }
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
            throw new Error("settings.env must be an object of string→string");
        }
        validateEnvObject(parsed);
        return parsed;
    }
    if (typeof env === "object" && !Array.isArray(env)) {
        validateEnvObject(env);
        return { ...env };
    }
    throw new Error("settings.env must be a string or an object of string→string");
}

// Split an editor shellArgs string into argv, honouring single/double
// quotes and backslash escapes. Not a full shell parser — it only has
// to cover flag lists like: --login -c "echo hi".
function splitShellArgs(text) {
    const args = [];
    let current = "";
    let quote = null;
    let escaped = false;
    let hasCurrent = false;
    for (const ch of text) {
        if (escaped) {
            current += ch;
            escaped = false;
            hasCurrent = true;
        } else if (ch === "\\" && quote !== "'") {
            escaped = true;
            hasCurrent = true;
        } else if (quote !== null) {
            if (ch === quote) quote = null;
            else current += ch;
            hasCurrent = true;
        } else if (ch === "'" || ch === '"') {
            quote = ch;
            hasCurrent = true;
        } else if (/\s/.test(ch)) {
            if (hasCurrent) {
                args.push(current);
                current = "";
                hasCurrent = false;
            }
        } else {
            current += ch;
            hasCurrent = true;
        }
    }
    if (escaped) current += "\\";
    if (quote !== null) throw new Error("settings.shellArgs has an unterminated quote");
    if (hasCurrent) args.push(current);
    return args;
}

function normalizeShellArgs(shellArgs) {
    if (shellArgs === undefined || shellArgs === null) return [];
    let args;
    if (typeof shellArgs === "string") {
        if (shellArgs.length > 4096) throw new Error("settings.shellArgs is too long");
        args = splitShellArgs(shellArgs);
    } else if (Array.isArray(shellArgs)) {
        args = shellArgs;
    } else {
        throw new Error("settings.shellArgs must be a string or an array of strings");
    }
    if (args.length > 64) throw new Error("settings.shellArgs has too many arguments");
    for (const arg of args) {
        if (typeof arg !== "string" || arg.length > 4096 || arg.includes("\0")) {
            throw new Error("settings.shellArgs entries must be strings of at most 4096 characters");
        }
    }
    return [...args];
}

function validateSettings(settings) {
    if (typeof settings !== "object" || settings === null || Array.isArray(settings)) {
        throw new Error("settings must be an object");
    }
    for (const [key, value] of Object.entries(settings)) {
        const kind = SETTINGS_TYPES[key];
        if (kind === undefined) throw new Error(`unknown settings key: ${key}`);
        switch (kind) {
            case "string": {
                const limit = STRING_LIMITS[key] || 4096;
                if (typeof value !== "string" || value.length > limit || value.includes("\0")) {
                    throw new Error(`settings.${key} must be a string of at most ${limit} characters`);
                }
                break;
            }
            case "name":
                if (typeof value !== "string" || !NAME_PATTERN.test(value)) {
                    throw new Error(`settings.${key} must match /^[A-Za-z0-9._-]+$/`);
                }
                break;
            case "shellArgs":
                normalizeShellArgs(value);
                break;
            case "env":
                normalizeEnv(value);
                break;
            case "pingAddr":
                if (
                    typeof value !== "string" ||
                    value.length === 0 ||
                    value.length > STRING_LIMITS.pingAddr ||
                    !(HOST_PATTERN.test(value) || (value.includes(":") && IPV6_PATTERN.test(value)))
                ) {
                    throw new Error("settings.pingAddr must be an IP address or hostname");
                }
                break;
            case "termFontSize":
                if (typeof value !== "number" || !Number.isFinite(value) || value < 6 || value > 72) {
                    throw new Error("settings.termFontSize must be a number 6-72");
                }
                break;
            case "clockHours":
                if (value !== 12 && value !== 24) throw new Error("settings.clockHours must be 12 or 24");
                break;
            case "monitor":
                if (!Number.isInteger(value) || value < 0 || value > 15) {
                    throw new Error("settings.monitor must be an integer 0-15");
                }
                break;
            case "boolean":
                if (typeof value !== "boolean") throw new Error(`settings.${key} must be a boolean`);
                break;
            case "port":
                // Base port; four extra terminals use port+2..port+5.
                if (!Number.isInteger(value) || value < 1024 || value > 65529) {
                    throw new Error("settings.port must be an integer 1024-65529");
                }
                break;
            case "audioVolume":
                if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
                    throw new Error("settings.audioVolume must be a number 0-1");
                }
                break;
            case "iface":
                if (
                    value !== false &&
                    (typeof value !== "string" || value.length > STRING_LIMITS.iface || /[\s\0]/.test(value))
                ) {
                    throw new Error("settings.iface must be a string or false");
                }
                break;
            case "maxmindAccountId":
                // MaxMind account IDs are numeric; empty = unset.
                if (typeof value !== "string" || (value !== "" && !/^[0-9]{1,20}$/.test(value))) {
                    throw new Error("settings.maxmindAccountId must be empty or a numeric MaxMind account ID");
                }
                break;
            case "maxmindLicenseKey":
                // Secret: validate shape only, never echo the value.
                if (
                    typeof value !== "string" ||
                    value.length > 128 ||
                    /[\s\0]/.test(value) ||
                    (value !== "" && value.length < 8)
                ) {
                    throw new Error("settings.maxmindLicenseKey must be empty or a MaxMind license key");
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

module.exports = { validateSettings, validateWindowState, normalizeEnv, normalizeShellArgs };
