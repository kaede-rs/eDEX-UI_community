// Which bridge writes need a main-side user confirmation dialog
// (Phase 11a, diffs Phase 12a). Renderer script is shell-equivalent,
// so persistence paths — changing the shell/env that runs at next
// launch, or registering shell shortcuts — prompt in main, and the
// dialog shows exactly what changes (env values are never shown,
// only key names). Ordinary settings saves (theme, font size, ...)
// must NOT prompt. An unreadable/missing current settings file does
// NOT skip confirmation when the save sets shell/shellArgs/env (or
// cwd/pingAddr): "no baseline" is not "no change".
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

// Dialog detail is renderer-influenced text: strip control chars
// (a newline could fake extra dialog lines) and cap the length.
function displayValue(value) {
    if (value === undefined || value === null || value === "") return "(unset)";
    // eslint-disable-next-line no-control-regex -- matching controls is the point
    const text = String(value).replace(/[\u0000-\u001f\u007f]/g, "?");
    return text.length > 256 ? `${text.slice(0, 256)}...` : text;
}

function envKeyDiff(currentEnv, nextEnv) {
    const added = [];
    const changed = [];
    const removed = [];
    for (const key of Object.keys(nextEnv)) {
        if (!(key in currentEnv)) added.push(key);
        else if (currentEnv[key] !== nextEnv[key]) changed.push(key);
    }
    for (const key of Object.keys(currentEnv)) {
        if (!(key in nextEnv)) removed.push(key);
    }
    const parts = [];
    if (added.length) parts.push(`added: ${added.sort().join(", ")}`);
    if (changed.length) parts.push(`changed: ${changed.sort().join(", ")}`);
    if (removed.length) parts.push(`removed: ${removed.sort().join(", ")}`);
    return parts.join("; ");
}

// Returns { reason, detail } when the save changes shell,
// shellArgs, env, cwd or pingAddr relative to the settings
// currently on disk, else null. cwd/pingAddr are included (Phase
// 12a): cwd picks the next launch's terminal directory (and FS
// seed root), pingAddr picks a network target — both are
// persistence a compromised renderer should not flip silently.
// Unchanged values (the normal editor save) never prompt.
function settingsChangeConfirmation(current, next) {
    if (!next || typeof next !== "object") return null;
    const changes = [];
    const lines = [];
    const baseline = current && typeof current === "object" ? current : null;

    const scalarChange = (key) => {
        if (next[key] === undefined) return;
        if (baseline && next[key] === baseline[key]) return;
        // No baseline: only a non-empty value counts as "setting" it.
        if (!baseline && (next[key] === null || next[key] === "")) return;
        changes.push(key);
        lines.push(`${key}: ${displayValue(baseline && baseline[key])} -> ${displayValue(next[key])}`);
    };
    scalarChange("shell");
    scalarChange("cwd");
    scalarChange("pingAddr");
    // GeoIP opt-in + MaxMind credentials (Phase 16): enabling a
    // network download and storing a secret are persistence a
    // compromised renderer should not flip silently. Only the
    // key names are shown, never the credential values.
    if (next.geoIpLookup !== undefined && (!baseline || next.geoIpLookup !== baseline.geoIpLookup)) {
        if (baseline || next.geoIpLookup === true) {
            changes.push("geoIpLookup");
            lines.push(
                `geoIpLookup: ${baseline && baseline.geoIpLookup === true ? "true" : "false"} -> ${next.geoIpLookup === true ? "true" : "false"}`
            );
        }
    }
    for (const key of ["maxmindAccountId", "maxmindLicenseKey"]) {
        if (next[key] === undefined) continue;
        const before = baseline ? baseline[key] || "" : "";
        if (next[key] === before) continue;
        changes.push(key);
        lines.push(`${key}: ${before ? "(set)" : "(unset)"} -> ${next[key] ? "(set)" : "(unset)"} (value not shown)`);
    }

    if (next.shellArgs !== undefined) {
        const nextArgs = normalizedOrRaw(normalizeShellArgs, next.shellArgs);
        const currentArgs = baseline ? normalizedOrRaw(normalizeShellArgs, baseline.shellArgs) : [];
        if (stableJson(nextArgs) !== stableJson(currentArgs)) {
            changes.push("shellArgs");
            const fmt = (args) => (Array.isArray(args) && args.length ? args.map(displayValue).join(" ") : "(none)");
            lines.push(`shellArgs: ${fmt(currentArgs)} -> ${fmt(nextArgs)}`);
        }
    }
    if (next.env !== undefined) {
        const nextEnv = normalizedOrRaw(normalizeEnv, next.env);
        const currentEnv = baseline ? normalizedOrRaw(normalizeEnv, baseline.env) : {};
        if (stableJson(nextEnv) !== stableJson(currentEnv)) {
            changes.push("env");
            const diff =
                nextEnv && typeof nextEnv === "object" && currentEnv && typeof currentEnv === "object"
                    ? envKeyDiff(currentEnv, nextEnv)
                    : "env changed";
            lines.push(`env keys ${diff} (values not shown)`);
        }
    }
    if (changes.length === 0) return null;
    if (!baseline) lines.unshift("Current settings could not be read; treating this as a new configuration.");
    return { reason: changes.join(", "), detail: lines.join("\n") };
}

function settingsChangeConfirmationReason(current, next) {
    const confirmation = settingsChangeConfirmation(current, next);
    return confirmation ? confirmation.reason : null;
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
    return shellShortcutsConfirmationDetail(onDisk, next) !== null;
}

// Dialog detail for added/changed shell shortcuts: trigger +
// command for each, so the user sees what would run.
function shellShortcutsConfirmationDetail(onDisk, next) {
    const before = shellShortcutSet(onDisk);
    const lines = [];
    if (Array.isArray(next)) {
        for (const s of next) {
            if (!s || s.type !== "shell" || s.enabled === false) continue;
            const key = `${s.trigger}\n${s.action}\n${s.linebreak ? "1" : "0"}`;
            if (!before.has(key)) {
                lines.push(`${displayValue(s.trigger)} -> ${displayValue(s.action)}`);
            }
        }
    }
    return lines.length > 0 ? lines.join("\n") : null;
}

module.exports = {
    settingsChangeConfirmation,
    settingsChangeConfirmationReason,
    shellShortcutsNeedConfirmation,
    shellShortcutsConfirmationDetail,
};
