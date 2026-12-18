// The Electrobun launcher injects loader variables for its CEF
// child (LD_PRELOAD=./libcef.so:./libvk_swiftshader.so, relative
// to the app bin dir) plus ELECTROBUN_*/COTTONTAIL_* bookkeeping.
// Inherited into the user's shell they are broken (ld.so errors
// on every command once cwd leaves the bin dir) and polluting.
// Strip them at terminal spawn; absolute user-set loader entries
// from the launching environment are kept, matching the
// Electron-era inheritance. settings.env cannot set LD_*/DYLD_*
// at all (settingsNormalize denylist), so nothing legitimate is
// lost here.
const LOADER_LIST_KEYS = new Set([
    "LD_PRELOAD",
    "LD_LIBRARY_PATH",
    "DYLD_LIBRARY_PATH",
    "DYLD_FALLBACK_LIBRARY_PATH",
    "DYLD_INSERT_LIBRARIES",
]);
const CEF_BASENAMES = new Set(["libcef.so", "libvk_swiftshader.so", "libEGL.so", "libGLESv2.so"]);

export function sanitizeTerminalEnv(env: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(env)) {
        if (key.startsWith("ELECTROBUN_") || key.startsWith("COTTONTAIL_")) continue;
        // Internal relaunch-handoff flag (main/boot.ts consumes
        // it, but shell-env may re-read it from the parent env).
        if (key === "EDEX_RELAUNCH_WAIT") continue;
        if (LOADER_LIST_KEYS.has(key)) {
            const kept = value
                .split(":")
                .filter((entry) => entry.startsWith("/") && !CEF_BASENAMES.has(entry.split("/").pop() ?? ""));
            if (kept.length === 0) continue;
            out[key] = kept.join(":");
            continue;
        }
        out[key] = value;
    }
    return out;
}
