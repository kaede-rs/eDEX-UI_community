// Which bridge writes need a main-side user confirmation dialog
// (Phase 11a). Renderer script is shell-equivalent, so persistence
// paths — changing the shell/env that runs at next launch, or
// registering shell shortcuts — prompt in main. Ordinary settings
// saves (theme, font size, ...) must NOT prompt.
const { normalizeEnv, normalizeShellArgs } = require("./validateSettings.js");

function stableJson(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
    return `{${Object.keys(value)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
        .join(",")}}`;
}

function normalizedOrRaw(fn, value) {
    try {
        return fn(value);
    } catch {
        return value;
    }
}

// Returns a human-readable reason when the save changes shell,
// shellArgs or env relative to the settings currently on disk,
// else null.
function settingsChangeConfirmationReason(current, next) {
    if (!current || !next) return null;
    const changes = [];
    if (next.shell !== undefined && next.shell !== current.shell) changes.push("shell");
    if (
        next.shellArgs !== undefined &&
        stableJson(normalizedOrRaw(normalizeShellArgs, next.shellArgs)) !==
            stableJson(normalizedOrRaw(normalizeShellArgs, current.shellArgs))
    ) {
        changes.push("shellArgs");
    }
    if (
        next.env !== undefined &&
        stableJson(normalizedOrRaw(normalizeEnv, next.env)) !== stableJson(normalizedOrRaw(normalizeEnv, current.env))
    ) {
        changes.push("env");
    }
    return changes.length > 0 ? changes.join(", ") : null;
}

function shellShortcutSet(shortcuts) {
    if (!Array.isArray(shortcuts)) return new Set();
    return new Set(
        shortcuts
            .filter((s) => s && s.type === "shell" && s.enabled !== false)
            .map((s) => `${s.trigger}\n${s.action}\n${s.linebreak ? "1" : "0"}`)
    );
}

// True when the new registration adds/changes a shell shortcut
// relative to the shortcuts file on disk. Re-registering the
// on-disk set at boot (the normal path) never prompts.
function shellShortcutsNeedConfirmation(onDisk, next) {
    const before = shellShortcutSet(onDisk);
    for (const entry of shellShortcutSet(next)) {
        if (!before.has(entry)) return true;
    }
    return false;
}

module.exports = { settingsChangeConfirmationReason, shellShortcutsNeedConfirmation };
