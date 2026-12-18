// Which bridge writes need a main-side user confirmation dialog.
// Renderer script is shell-equivalent,
// so persistence paths — changing the shell/env that runs at next
// launch, or registering shell shortcuts — prompt in main, and the
// dialog shows exactly what changes (env values are never shown,
// only key names). Ordinary settings saves (theme, font size, ...)
// must NOT prompt. An unreadable/missing current settings file does
// NOT skip confirmation when the save sets shell/shellArgs/env (or
// cwd/pingAddr): "no baseline" is not "no change".
import { normalizeEnv, normalizeShellArgs } from "./settingsNormalize.js";

// Settings arrive from the renderer/disk boundary: fields stay
// unknown and are compared/displayed defensively below.
export interface ConfirmSettings {
    shell?: unknown;
    cwd?: unknown;
    pingAddr?: unknown;
    geoIpLookup?: unknown;
    maxmindAccountId?: unknown;
    maxmindLicenseKey?: unknown;
    shellArgs?: unknown;
    env?: unknown;
    [key: string]: unknown;
}

export interface ShortcutLike {
    type?: unknown;
    enabled?: unknown;
    trigger?: unknown;
    action?: unknown;
    linebreak?: unknown;
}

function stableJson(value: unknown): string | undefined {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
        .join(",")}}`;
}

function normalizedOrRaw(fn: (value: unknown) => unknown, value: unknown): unknown {
    try {
        return fn(value);
    } catch {
        return value;
    }
}

// Dialog detail is renderer-influenced text: strip control chars
// (a newline could fake extra dialog lines) and cap the length.
function displayValue(value: unknown): string {
    if (value === undefined || value === null || value === "") return "(unset)";
    // eslint-disable-next-line no-control-regex -- matching controls is the point
    const text = String(value).replace(/[\u0000-\u001f\u007f]/g, "?");
    // Never silently truncate what the user is approving: a cut
    // value says so, with the full length, so Allow is informed.
    return text.length > 256 ? `${text.slice(0, 256)}... [truncated, ${text.length} chars total]` : text;
}

function envKeyDiff(currentEnv: Record<string, unknown>, nextEnv: Record<string, unknown>): string {
    const added: string[] = [];
    const changed: string[] = [];
    const removed: string[] = [];
    for (const key of Object.keys(nextEnv)) {
        if (!(key in currentEnv)) added.push(key);
        else if (currentEnv[key] !== nextEnv[key]) changed.push(key);
    }
    for (const key of Object.keys(currentEnv)) {
        if (!(key in nextEnv)) removed.push(key);
    }
    const parts: string[] = [];
    if (added.length) parts.push(`added: ${added.sort().join(", ")}`);
    if (changed.length) parts.push(`changed: ${changed.sort().join(", ")}`);
    if (removed.length) parts.push(`removed: ${removed.sort().join(", ")}`);
    return parts.join("; ");
}

// Returns { reason, detail } when the save changes shell,
// shellArgs, env, cwd or pingAddr relative to the settings
// currently on disk, else null. cwd/pingAddr are included:
// cwd picks the next launch's terminal directory (and FS
// seed root), pingAddr picks a network target — both are
// persistence a compromised renderer should not flip silently.
// Unchanged values (the normal editor save) never prompt.
export function settingsChangeConfirmation(current: unknown, next: unknown): { reason: string; detail: string } | null {
    if (!next || typeof next !== "object") return null;
    const nextSettings = next as ConfirmSettings;
    const changes: string[] = [];
    const lines: string[] = [];
    const baseline = current && typeof current === "object" ? (current as ConfirmSettings) : null;

    const scalarChange = (key: "shell" | "cwd" | "pingAddr"): void => {
        if (nextSettings[key] === undefined) return;
        if (baseline && nextSettings[key] === baseline[key]) return;
        // No baseline: only a non-empty value counts as "setting" it.
        if (!baseline && (nextSettings[key] === null || nextSettings[key] === "")) return;
        changes.push(key);
        lines.push(`${key}: ${displayValue(baseline && baseline[key])} -> ${displayValue(nextSettings[key])}`);
    };
    scalarChange("shell");
    scalarChange("cwd");
    scalarChange("pingAddr");
    // GeoIP opt-in + MaxMind credentials: enabling a
    // network download and storing a secret are persistence a
    // compromised renderer should not flip silently. Only the
    // key names are shown, never the credential values.
    if (nextSettings.geoIpLookup !== undefined && (!baseline || nextSettings.geoIpLookup !== baseline.geoIpLookup)) {
        if (baseline || nextSettings.geoIpLookup === true) {
            changes.push("geoIpLookup");
            lines.push(
                `geoIpLookup: ${baseline && baseline.geoIpLookup === true ? "true" : "false"} -> ${nextSettings.geoIpLookup === true ? "true" : "false"}`
            );
        }
    }
    for (const key of ["maxmindAccountId", "maxmindLicenseKey"] as const) {
        if (nextSettings[key] === undefined) continue;
        const before = baseline ? baseline[key] || "" : "";
        if (nextSettings[key] === before) continue;
        changes.push(key);
        lines.push(
            `${key}: ${before ? "(set)" : "(unset)"} -> ${nextSettings[key] ? "(set)" : "(unset)"} (value not shown)`
        );
    }

    if (nextSettings.shellArgs !== undefined) {
        const nextArgs = normalizedOrRaw(normalizeShellArgs, nextSettings.shellArgs);
        const currentArgs = baseline ? normalizedOrRaw(normalizeShellArgs, baseline.shellArgs) : [];
        if (stableJson(nextArgs) !== stableJson(currentArgs)) {
            changes.push("shellArgs");
            const fmt = (args: unknown): string =>
                Array.isArray(args) && args.length ? args.map(displayValue).join(" ") : "(none)";
            lines.push(`shellArgs: ${fmt(currentArgs)} -> ${fmt(nextArgs)}`);
        }
    }
    if (nextSettings.env !== undefined) {
        const nextEnv = normalizedOrRaw(normalizeEnv, nextSettings.env);
        const currentEnv = baseline ? normalizedOrRaw(normalizeEnv, baseline.env) : {};
        if (stableJson(nextEnv) !== stableJson(currentEnv)) {
            changes.push("env");
            const diff =
                nextEnv && typeof nextEnv === "object" && currentEnv && typeof currentEnv === "object"
                    ? envKeyDiff(currentEnv as Record<string, unknown>, nextEnv as Record<string, unknown>)
                    : "env changed";
            lines.push(`env keys ${diff} (values not shown)`);
        }
    }
    if (changes.length === 0) return null;
    if (!baseline) lines.unshift("Current settings could not be read; treating this as a new configuration.");
    return { reason: changes.join(", "), detail: lines.join("\n") };
}

export function settingsChangeConfirmationReason(current: unknown, next: unknown): string | null {
    const confirmation = settingsChangeConfirmation(current, next);
    return confirmation ? confirmation.reason : null;
}

function shellShortcutSet(shortcuts: unknown): Set<string> {
    if (!Array.isArray(shortcuts)) return new Set();
    return new Set(
        (shortcuts as ShortcutLike[])
            .filter((s) => s && s.type === "shell" && s.enabled !== false)
            .map((s) => `${s.trigger}\n${s.action}\n${s.linebreak ? "1" : "0"}`)
    );
}

// True when the new registration adds/changes a shell shortcut
// relative to the shortcuts file on disk. Re-registering the
// on-disk set at boot (the normal path) never prompts.
export function shellShortcutsNeedConfirmation(onDisk: unknown, next: unknown): boolean {
    return shellShortcutsConfirmationDetail(onDisk, next) !== null;
}

// Dialog detail for added/changed shell shortcuts: trigger +
// command for each, so the user sees what would run.
export function shellShortcutsConfirmationDetail(onDisk: unknown, next: unknown): string | null {
    const before = shellShortcutSet(onDisk);
    const lines: string[] = [];
    if (Array.isArray(next)) {
        for (const s of next as ShortcutLike[]) {
            if (!s || s.type !== "shell" || s.enabled === false) continue;
            const key = `${s.trigger}\n${s.action}\n${s.linebreak ? "1" : "0"}`;
            if (!before.has(key)) {
                lines.push(`${displayValue(s.trigger)} -> ${displayValue(s.action)}`);
            }
        }
    }
    return lines.length > 0 ? lines.join("\n") : null;
}
