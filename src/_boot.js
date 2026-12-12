const signale = require("signale");
const {
    app,
    BrowserWindow,
    dialog,
    shell,
    clipboard,
    globalShortcut,
    screen,
    session,
    ipcMain: ipc,
} = require("electron");
let win, tty, extraTtys;

process.on("uncaughtException", (e) => {
    signale.fatal(e);
    dialog.showErrorBox("eDEX-UI crashed", e.message || "Cannot retrieve error message.");
    if (typeof tty !== "undefined" && tty) {
        tty.close();
    }
    if (typeof extraTtys !== "undefined" && extraTtys) {
        Object.keys(extraTtys).forEach((key) => {
            if (extraTtys[key] !== null) {
                extraTtys[key].close();
            }
        });
    }
    process.exit(1);
});

signale.start(`Starting eDEX-UI v${app.getVersion()}`);
signale.info(`With Node ${process.versions.node} and Electron ${process.versions.electron}`);
signale.info(`Renderer is Chrome ${process.versions.chrome}`);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
    signale.fatal("Error: Another instance of eDEX is already running. Cannot proceed.");
    app.exit(1);
}

// Second launch: focus/restore the existing window instead of the
// new process dying silently behind it (Phase 12a).
app.on("second-instance", () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
});

signale.time("Startup");

const path = require("path");
const os = require("os");
const { pathToFileURL } = require("url");
const fs = require("fs");
const https = require("https");
const net = require("net");
const mime = require("mime-types");
// color 5 is ESM-only: require(esm) on Node 22.12+ returns the module
// namespace, so the callable constructor lives on `.default`.
const Color = require("color").default;
const which = require("which");
const geoLookup = require("./lib/geoLookup.js");
const { isPublicIp } = require("./lib/ipAddress.js");
const { compareUpdateStatus } = require("./lib/updateStatus.js");
const { validateSettings, normalizeEnv, normalizeShellArgs } = require("./lib/validateSettings.js");
const { handle, on, setAppWindow } = require("./lib/ipcGuard.js");
const { FsCapabilities, displayOnlyEntries } = require("./lib/fsCapabilities.js");
const { settingsChangeConfirmation, shellShortcutsConfirmationDetail } = require("./lib/confirmPolicy.js");
const { mirrorAssetsAsync } = require("./lib/assetMirror.js");
const { planWindowGeometry, needsGeometryFallback } = require("./lib/windowGeometry.js");
const { migrateSettingsCwd } = require("./lib/migrateCwd.js");
const { computeTerminalColors } = require("./lib/terminalColors.js");
const { defaultSettings } = require("./lib/bootDefaults.js");
const { writeFileAtomicSync, writeFileAtomic } = require("./lib/atomicWrite.js");
const { reserveExtraTerminalSlot, releaseExtraTerminalSlot } = require("./lib/terminalSlots.js");
const { isPortFree, findFreePort } = require("./lib/portProbe.js");
// Actual main-terminal port after the availability probe/fallback
// (Phase 12a); null until initApp chooses it, before createWindow,
// so the renderer's getAppInfo always carries the real port.
let actualTerminalPort = null;
// file-icons.json is 3.1MB: load lazily on first use, not at boot.
let matchIcon = null;
let fileIcons = null;
function loadFileIcons() {
    if (!fileIcons) {
        matchIcon = require("./assets/misc/file-icons-match.js");
        fileIcons = require("./assets/icons/file-icons.json");
    }
    return fileIcons;
}
// Boot timing origin is process start (process.uptime), not this
// script's first lines: Electron init + the requires above are part
// of the blank interval the user sees, and the old Date.now() origin
// hid them (Phase 12b). "terminal usable" is the socket connect
// while the shell is still invisible; the renderer reports
// "terminal visible + focused" separately when initUI reveals and
// focuses it seconds later.
function bootTiming(label) {
    signale.info(`Boot timing: ${label} at +${Math.round(process.uptime() * 1000)}ms`);
}
bootTiming("main script loaded");
const Terminal = require("./classes/terminal.class.js").Terminal;

// Path constants up front: handlers below reference them, and
// reading order should not require hunting hundreds of lines down.
const settingsFile = path.join(app.getPath("userData"), "settings.json");
const shortcutsFile = path.join(app.getPath("userData"), "shortcuts.json");
const lastWindowStateFile = path.join(app.getPath("userData"), "lastWindowState.json");
const themesDir = path.join(app.getPath("userData"), "themes");
const innerThemesDir = path.join(__dirname, "assets/themes");
const kblayoutsDir = path.join(app.getPath("userData"), "keyboards");
const innerKblayoutsDir = path.join(__dirname, "assets/kb_layouts");
const fontsDir = path.join(app.getPath("userData"), "fonts");
const innerFontsDir = path.join(__dirname, "assets/fonts");

// Asset mirror (themes/keyboards/fonts into userData) runs async
// after window creation (Phase 12b): it used to hash/copy
// synchronously before app.whenReady, blocking first paint ~98ms
// on a fresh install. The theme/keyboard bridge handlers await
// this promise, so a fresh install still gets its theme, layout
// and fonts (fonts load from fontsDir after getTheme resolves).
// Settings/shortcuts/window-state creation stays synchronous and
// pre-window: loadSettings and the FS protected-file capture need
// those files to exist before initApp runs.
let resolveMirrorReady;
const mirrorReady = new Promise((resolve) => {
    resolveMirrorReady = resolve;
});
function startAssetMirror() {
    signale.pending("Mirroring internal assets...");
    Promise.all([
        mirrorAssetsAsync(innerThemesDir, themesDir),
        mirrorAssetsAsync(innerKblayoutsDir, kblayoutsDir),
        mirrorAssetsAsync(innerFontsDir, fontsDir),
    ])
        .then(() => bootTiming("asset mirror done"))
        .catch((err) => signale.warn(`Asset mirror failed: ${err.message}`))
        .finally(() => resolveMirrorReady());
}

// --- eDEX bridge (Phase 5a): main side of the `window.edex` preload API ---
// The renderer talks to main only through contextBridge; these handlers are
// that API's main side. Keep them thin and validating: every argument
// crossing IPC is untrusted renderer input. Stateless handlers register
// here; handlers needing window/settings/shell state live in app.whenReady()
// below (ttyspawn, theme/kb overrides).

function readJsonFile(filePath) {
    return JSON.parse(fs.readFileSync(filePath, { encoding: "utf-8" }));
}

function readSettingsSync() {
    return loadSettings();
}

// Bridge rule (§1.2 rule 4): validation failures are rejected with a plain
// error and logged via signale.warn — never silently coerced.
function reject(message) {
    signale.warn(`Bridge validation: ${message}`);
    throw new Error(message);
}

// Main-side confirmation for persistence-affecting bridge writes
// (Phase 11a): renderer script is shell-equivalent, so changing
// shell/env, adding shell shortcuts, or writing dotfiles prompts
// here, where renderer content cannot fake the answer. Default is
// Cancel. Ordinary settings saves never reach this.
async function confirmInMain(title, detail) {
    if (!win || win.isDestroyed()) return false;
    const { response } = await dialog.showMessageBox(win, {
        type: "warning",
        buttons: ["Cancel", "Allow"],
        defaultId: 0,
        cancelId: 0,
        title,
        message: title,
        detail,
    });
    return response === 1;
}

function requireAbsolutePath(value, label) {
    if (typeof value !== "string" || !path.isAbsolute(value)) {
        reject(`${label} must be an absolute path`);
    }
    return value;
}

function requireName(value, label) {
    if (typeof value !== "string" || !/^[A-Za-z0-9._-]+$/.test(value)) {
        reject(`${label} must match /^[A-Za-z0-9._-]+$/`);
    }
    return value;
}

// Semantic settings checks that need the filesystem (Phase 10a):
// shell must resolve to an existing executable, cwd must be an
// existing directory. Pure shape/range checks live in
// lib/validateSettings.js.
async function validateSettingsSemantics(settings) {
    if (settings.shell !== undefined) {
        if (typeof settings.shell !== "string" || settings.shell.length === 0) {
            throw new Error("settings.shell must be a non-empty string");
        }
        const resolved = await which(settings.shell).catch(() => null);
        if (!resolved) throw new Error(`settings.shell is not an existing executable: ${settings.shell}`);
        const stat = await fs.promises.stat(resolved).catch(() => null);
        if (!stat || !stat.isFile()) throw new Error(`settings.shell is not a file: ${settings.shell}`);
        if (process.platform !== "win32" && (stat.mode & 0o111) === 0) {
            throw new Error(`settings.shell is not executable: ${settings.shell}`);
        }
    }
    if (settings.cwd !== undefined) {
        if (typeof settings.cwd !== "string" || !path.isAbsolute(settings.cwd)) {
            throw new Error("settings.cwd must be an absolute path");
        }
        const stat = await fs.promises.stat(settings.cwd).catch(() => null);
        if (!stat || !stat.isDirectory()) {
            throw new Error(`settings.cwd is not an existing directory: ${settings.cwd}`);
        }
    }
}

// Load settings.json without ever hanging startup (Phase 10a): a
// missing/broken/non-object file falls back to defaults with a
// warning (the broken file is left untouched for the user to fix),
// unknown/invalid values fall back per-field, and env/shellArgs are
// normalized to the shapes the terminal spawn needs.
function loadSettings() {
    const defaults = defaultSettings();
    let parsed;
    try {
        parsed = readJsonFile(settingsFile);
    } catch (err) {
        signale.warn(`Could not read settings file (${err.message}); using default settings.`);
        return defaults;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        signale.warn("Settings file is not a JSON object; using default settings.");
        return defaults;
    }
    const settings = { ...defaults };
    for (const [key, value] of Object.entries(parsed)) {
        try {
            validateSettings({ [key]: value });
            settings[key] = value;
        } catch (err) {
            signale.warn(`Ignoring invalid setting ${key}: ${err.message}`);
        }
    }
    try {
        settings.env = normalizeEnv(settings.env);
    } catch (err) {
        signale.warn(`Ignoring invalid settings.env: ${err.message}`);
        settings.env = {};
    }
    try {
        settings.shellArgs = normalizeShellArgs(settings.shellArgs);
    } catch (err) {
        signale.warn(`Ignoring invalid settings.shellArgs: ${err.message}`);
        settings.shellArgs = [];
    }
    return settings;
}

function getWin() {
    if (!win || win.isDestroyed()) throw new Error("window not created yet");
    return win;
}

// app
let cachedIsArch = null;
handle(ipc, "edex:app:getAppInfo", () => {
    if (cachedIsArch === null) {
        try {
            cachedIsArch =
                process.platform === "linux" &&
                fs.existsSync("/etc/os-release") &&
                fs.readFileSync("/etc/os-release", "utf-8").includes("arch");
        } catch {
            cachedIsArch = false;
        }
    }
    const isArch = cachedIsArch;
    return {
        version: app.getVersion(),
        electronVersion: process.versions.electron,
        chromeVersion: process.versions.chrome,
        nodeVersion: process.versions.node,
        platform: process.platform,
        argv: {
            nointro: process.argv.includes("--nointro"),
            nocursor: process.argv.includes("--nocursor"),
        },
        isArch,
        terminalPort: actualTerminalPort,
    };
});
handle(ipc, "edex:app:getPaths", () => ({
    userData: app.getPath("userData"),
    themesDir,
    // The const is named kblayoutsDir in _boot.js; the bridge property
    // stays keyboardsDir (what the renderer reads).
    keyboardsDir: kblayoutsDir,
    fontsDir,
    geoIPCacheDir: path.join(app.getPath("userData"), "geoIPcache"),
}));
handle(ipc, "edex:app:getUptime", () => os.uptime());
handle(ipc, "edex:app:getAllDisplays", () => screen.getAllDisplays());
on(ipc, "edex:app:focus", () => {
    if (win && !win.isDestroyed()) win.focus();
});
// Renderer-reported boot milestones (Phase 12b): fixed label set,
// stamped here on the process.uptime origin so renderer and main
// timings share one clock. rendererMs (performance.now in the
// renderer) is logged alongside when supplied.
const RENDERER_BOOT_LABELS = new Set(["terminal visible + focused", "first-contentful-paint"]);
on(ipc, "edex:app:bootTiming", (e, label, rendererMs) => {
    if (!RENDERER_BOOT_LABELS.has(label)) return;
    const suffix =
        typeof rendererMs === "number" && Number.isFinite(rendererMs) && rendererMs >= 0
            ? ` (renderer +${Math.round(rendererMs)}ms)`
            : "";
    bootTiming(`${label}${suffix}`);
});
on(ipc, "edex:app:quit", () => app.quit());
on(ipc, "edex:app:relaunch", () => {
    app.relaunch();
    app.exit(0);
});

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
    requireName(name, "theme name");
    await mirrorReady;
    return readJsonFile(path.join(themesDir, `${name}.json`));
});
handle(ipc, "edex:assets:getKeyboardLayout", async (e, name) => {
    requireName(name, "keyboard layout name");
    await mirrorReady;
    return readJsonFile(path.join(kblayoutsDir, `${name}.json`));
});
handle(ipc, "edex:assets:getBootLog", () =>
    fs.readFileSync(path.join(__dirname, "assets", "misc", "boot_log.txt"), "utf-8").split("\n")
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
    return fs.readFileSync(path.join(__dirname, relPath), "utf-8");
});
handle(ipc, "edex:assets:getFileIcons", () => loadFileIcons());
// grid.json (1.8MB) parsed once in main and sent as an object via
// structured clone; renderer no longer JSON.parses a 1.8MB string.
let gridDataCache = null;
handle(ipc, "edex:assets:getGridData", () => {
    if (!gridDataCache) {
        gridDataCache = JSON.parse(fs.readFileSync(path.join(__dirname, "assets/misc/grid.json"), "utf-8"));
    }
    return gridDataCache;
});
handle(ipc, "edex:assets:matchIcons", (e, names) => {
    if (!Array.isArray(names) || names.length > 10000) reject("names must be an array of at most 10000 entries");
    loadFileIcons();
    return names.map((n) => {
        if (typeof n !== "string" || n.length > 512) reject("icon names must be strings of at most 512 characters");
        return matchIcon(n);
    });
});

// log
// Unknown type → signale.warn + drop; content truncated to 4096 chars (§2.4).
const LOG_TYPES = [
    "fatal",
    "error",
    "warn",
    "info",
    "debug",
    "note",
    "success",
    "pending",
    "watch",
    "complete",
    "start",
    "time",
    "timeEnd",
];
on(ipc, "edex:log:log", (e, type, content) => {
    if (typeof type !== "string" || !LOG_TYPES.includes(type)) {
        signale.warn(`Bridge validation: unknown log type: ${String(type)}`);
        return;
    }
    signale[type](String(content).slice(0, 4096));
});

// terminal
handle(ipc, "edex:terminal:computeColors", (e, colorFilter, themeColor) =>
    computeTerminalColors(Color, colorFilter, themeColor)
);
// Per-launch terminal socket token, delivered only through this
// bridge (Phase 10a). The registry is populated when terminals are
// created in app.whenReady(); unknown ports are rejected.
const terminalRegistry = new Map();
handle(ipc, "edex:terminal:getConnection", (e, port) => {
    if (!Number.isInteger(port)) reject("terminal port must be an integer");
    const term = terminalRegistry.get(port);
    if (!term) reject(`no terminal on port ${port}`);
    return { port, token: term.token };
});
// Forward renderer -> terminal-server messages. The server registered
// on(ipc, "terminal_channel-<port>") and expects the real IpcMainEvent
// (it stores e.sender as its renderer), so re-emit with the same event.
// Validated (§2.6): port is an integer, the command is "Renderer startup"
// or "Resize", and Resize cols/rows are the zero-padded 3-digit strings
// the client sends.
on(ipc, "edex:terminal:send", (e, port, ...args) => {
    if (!Number.isInteger(port)) {
        signale.warn(`Bridge validation: terminal.send port must be an integer, got ${String(port)}`);
        return;
    }
    if (args[0] !== "Renderer startup" && args[0] !== "Resize") {
        signale.warn(`Bridge validation: unknown terminal command: ${String(args[0])}`);
        return;
    }
    if (
        args[0] === "Resize" &&
        (typeof args[1] !== "string" ||
            !/^\d{3}$/.test(args[1]) ||
            typeof args[2] !== "string" ||
            !/^\d{3}$/.test(args[2]))
    ) {
        signale.warn("Bridge validation: Resize cols/rows must be 3-digit numeric strings");
        return;
    }
    ipc.emit(`terminal_channel-${port}`, e, ...args);
});

// window
handle(ipc, "edex:window:toggleFullscreen", () => {
    const w = getWin();
    const next = !w.isFullScreen();
    w.setFullScreen(next);
    // Persist via the same window-state file the renderer used to write
    // itself (§2.7) — main owns the file now.
    try {
        writeFileAtomicSync(lastWindowStateFile, JSON.stringify({ useFullscreen: next }, "", 4));
    } catch (err) {
        signale.warn(`Could not persist window state: ${err.message}`);
    }
    return next;
});
handle(ipc, "edex:window:setFullscreen", (e, on) => {
    if (typeof on !== "boolean") reject("setFullscreen argument must be a boolean");
    getWin().setFullScreen(on);
    return on;
});
handle(ipc, "edex:window:isFullscreen", () => getWin().isFullScreen());
handle(ipc, "edex:window:minimize", () => {
    getWin().minimize();
    return true;
});
handle(ipc, "edex:window:setSize", (e, w, h) => {
    if (!Number.isInteger(w) || !Number.isInteger(h)) reject("setSize arguments must be integers");
    // Clamp to sane bounds (§2.7) and to the current display's work
    // area, so the renderer's 16:9 resize loop can never grow the
    // window past the output (Phase 8).
    const workArea = screen.getDisplayMatching(getWin().getBounds()).workArea;
    getWin().setSize(Math.min(workArea.width, Math.max(320, w)), Math.min(workArea.height, Math.max(320, h)));
    return true;
});
handle(ipc, "edex:window:getSize", () => getWin().getSize());
handle(ipc, "edex:window:isMaximized", () => getWin().isMaximized());
handle(ipc, "edex:window:unmaximize", () => {
    getWin().unmaximize();
    return true;
});
handle(ipc, "edex:window:toggleDevTools", () => {
    if (app.isPackaged) reject("DevTools are disabled in packaged builds");
    getWin().webContents.toggleDevTools();
    return true;
});

// global shortcuts: main registers them (globalShortcut) and forwards the
// triggered shortcut descriptor to the renderer, which owns the action
// (app shortcut dispatch or writing a shell command to the active tab).
// Validated (§2.8): trigger is a string, type is "app" or "shell", app
// actions are in the allowlist (TAB_X expands to TAB_1..TAB_5, replacing
// the first "X" in the trigger, exactly as the renderer used to), shell
// actions are arbitrary command strings main never executes. Failed
// registrations are reported per-trigger, not fatal. The full descriptor
// (not just action/shellCommand) is forwarded on trigger: the renderer
// needs `type` and `linebreak` to dispatch, and the design's
// (action, shellCommand) signature drops both — recorded as a Ruling.
const APP_SHORTCUT_ACTIONS = [
    "COPY",
    "PASTE",
    "NEXT_TAB",
    "PREVIOUS_TAB",
    "TAB_1",
    "TAB_2",
    "TAB_3",
    "TAB_4",
    "TAB_5",
    "SETTINGS",
    "SHORTCUTS",
    "FUZZY_SEARCH",
    "FS_LIST_VIEW",
    "FS_DOTFILES",
    "KB_PASSMODE",
    "DEV_DEBUG",
    "DEV_RELOAD",
];
handle(ipc, "edex:shortcuts:registerAll", async (e, shortcuts) => {
    if (!Array.isArray(shortcuts) || shortcuts.length > 1024) {
        reject("shortcuts must be an array of at most 1024 entries");
    }
    let onDiskShortcuts = [];
    try {
        const parsed = readJsonFile(shortcutsFile);
        if (Array.isArray(parsed)) onDiskShortcuts = parsed;
    } catch {
        onDiskShortcuts = [];
    }
    const shortcutDetail = shellShortcutsConfirmationDetail(onDiskShortcuts, shortcuts);
    if (
        shortcutDetail &&
        !(await confirmInMain(
            "Allow new shell shortcut?",
            `The UI requested registering shell-command shortcut(s) not in shortcuts.json:\n\n${shortcutDetail}`
        ))
    ) {
        reject("shell shortcut registration cancelled by user");
    }
    globalShortcut.unregisterAll();
    const registered = [];
    const failed = [];
    for (const s of shortcuts) {
        if (
            !s ||
            typeof s !== "object" ||
            typeof s.trigger !== "string" ||
            s.trigger.length > 64 ||
            s.enabled === false
        )
            continue;
        if (typeof s.action === "string" && s.action.length > 4096) {
            failed.push(s.trigger);
            continue;
        }
        if (s.type !== "app" && s.type !== "shell") {
            failed.push(s.trigger);
            continue;
        }
        if (s.type === "app" && s.action !== "TAB_X" && !APP_SHORTCUT_ACTIONS.includes(s.action)) {
            failed.push(s.trigger);
            continue;
        }
        if (s.type === "shell" && typeof s.action !== "string") {
            failed.push(s.trigger);
            continue;
        }
        // Expand TAB_X into five registrations (TAB_1..TAB_5), same as the
        // renderer used to do in registerKeyboardShortcuts().
        const expansions =
            s.type === "app" && s.action === "TAB_X"
                ? [1, 2, 3, 4, 5].map((i) => ({
                      trigger: s.trigger.replace("X", String(i)),
                      descriptor: { ...s, action: `TAB_${i}` },
                  }))
                : [{ trigger: s.trigger, descriptor: s }];
        for (const { trigger, descriptor } of expansions) {
            let ok;
            try {
                ok = globalShortcut.register(trigger, () => {
                    if (win && !win.isDestroyed()) win.webContents.send("edex:shortcuts:trigger", descriptor);
                });
            } catch {
                ok = false;
            }
            if (ok) registered.push(trigger);
            else failed.push(trigger);
        }
    }
    return { registered, failed };
});
handle(ipc, "edex:shortcuts:unregisterAll", () => {
    globalShortcut.unregisterAll();
    return true;
});

// clipboard
// Clipboard read cannot be tied to a paste gesture from main (the
// bridge call carries no user-activation proof); it stays available
// for the terminal paste shortcut and is recorded as a residual
// renderer-compromise impact (Phase 11a).
handle(ipc, "edex:clipboard:readText", () => clipboard.readText());
handle(ipc, "edex:clipboard:writeText", (e, text) => {
    if (typeof text !== "string" || text.length > 1024 * 1024) {
        reject("clipboard text must be a string of at most 1 MiB");
    }
    clipboard.writeText(text);
    return true;
});

// shell
// Only http(s) ever reaches shell.openExternal — arbitrary schemes
// (file:, ms-*, app-specific protocol handlers) are an execution
// vector from renderer content (Phase 10a).
function requireHttpUrl(urlString) {
    if (typeof urlString !== "string" || urlString.length > 4096) {
        reject("openExternal only allows http(s) URLs");
    }
    let parsed;
    try {
        parsed = new URL(urlString);
    } catch {
        reject("openExternal only allows http(s) URLs");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        reject("openExternal only allows http(s) URLs");
    }
    return parsed.href;
}
handle(ipc, "edex:shell:openExternal", async (e, urlString) => {
    await shell.openExternal(requireHttpUrl(urlString));
    return true;
});

// Filesystem capabilities (Phase 10a, lib/fsCapabilities.js): main
// tracks seed roots (home, userData, configured/terminal cwd), browsed
// dirs, listed entries and read files. Renderer-chosen roots no
// longer grant anything by themselves.
// Seed roots are userData + the terminal cwd (granted in initApp
// and on every cwd change) — NOT the whole home directory, and
// mounts grant nothing until picked in the disk view (Phase 11a).
const fsCaps = new FsCapabilities({
    seedRoots: [app.getPath("userData")],
    // Phase 12a: main-owned config is never readable/writable via
    // the FS bridge (any platform); getSettings/saveSettings are
    // the only path, and shell/env changes there prompt with a diff.
    protectedFiles: [settingsFile, shortcutsFile],
});

function refreshMountRoots() {
    if (process.platform === "win32") {
        const drives = [];
        for (let i = 65; i <= 90; i++) {
            const drive = `${String.fromCharCode(i)}:\\`;
            if (fs.existsSync(drive)) drives.push(drive);
        }
        fsCaps.setMountRoots(drives);
        return;
    }
    try {
        const mounts = fs
            .readFileSync("/proc/mounts", "utf-8")
            .split("\n")
            .map((line) => line.split(" ")[1])
            .filter(Boolean)
            .map((mount) => mount.replace(/\\040/g, " ").replace(/\\011/g, "\t"));
        fsCaps.setMountRoots(mounts);
    } catch {
        fsCaps.setMountRoots(["/"]);
    }
}
refreshMountRoots();

const EXECUTABLE_EXTENSIONS = new Set([
    ".exe",
    ".bat",
    ".cmd",
    ".com",
    ".scr",
    ".ps1",
    ".sh",
    ".bash",
    ".zsh",
    ".desktop",
    ".appimage",
    ".msi",
    ".jar",
    ".run",
    ".bin",
]);
handle(ipc, "edex:shell:openPath", async (e, targetPath) => {
    const resolved = requireAbsolutePath(targetPath, "openPath path");
    if (!fsCaps.canOpen(resolved)) {
        reject("openPath denied: path was not listed in the file browser");
    }
    const stat = await fs.promises.stat(resolved).catch(() => null);
    if (!stat) reject("openPath denied: path does not exist");
    if (!stat.isDirectory()) {
        if (EXECUTABLE_EXTENSIONS.has(path.extname(resolved).toLowerCase())) {
            reject("openPath denied: executable file types are not opened");
        }
        if (process.platform !== "win32" && (stat.mode & 0o111) !== 0) {
            reject("openPath denied: executable files are not opened");
        }
    }
    return shell.openPath(resolved);
});

// update: the fork has no release repository yet. Checking upstream
// GitSquared/edex-ui would offer upstream binaries as "updates" to
// this fork, so the check is disabled until the fork owner sets
// UPDATE_REPOSITORY (Phase 10a; see docs/PHASE-10a.md). When set, the
// fetch is pinned to api.github.com/repos/<repo>, with status,
// timeout and size validation, and the release URL must stay on
// github.com/<repo>.
const UPDATE_REPOSITORY = null; // TODO(fork owner): "owner/repo"
handle(ipc, "edex:update:checkForUpdate", async () => {
    if (!UPDATE_REPOSITORY) {
        signale.info("UpdateChecker: no fork release repository configured; update check disabled.");
        return { status: "failed", error: "update check disabled: no fork repository configured" };
    }
    const current = app.getVersion();
    const options = {
        protocol: "https:",
        host: "api.github.com",
        path: `/repos/${UPDATE_REPOSITORY}/releases/latest`,
        headers: { "User-Agent": "eDEX-UI UpdateChecker", Accept: "application/vnd.github+json" },
        timeout: 5000,
    };
    return new Promise((resolve) => {
        const fail = (err) => {
            signale.note("UpdateChecker: Could not fetch latest release from GitHub's API.");
            signale.debug(`Error: ${err}`);
            resolve({ status: "failed", error: String(err && err.message ? err.message : err) });
        };
        const req = https.get(options, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                fail(new Error(`GitHub API returned HTTP ${res.statusCode}`));
                return;
            }
            const chunks = [];
            let size = 0;
            res.on("data", (chunk) => {
                size += chunk.length;
                if (size > 1024 * 1024) {
                    req.destroy(new Error("GitHub API response too large"));
                    return;
                }
                chunks.push(chunk);
            });
            res.on("end", () => {
                try {
                    const release = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
                    if (typeof release.tag_name !== "string" || !/^v?\d+\.\d+\.\d+$/.test(release.tag_name)) {
                        throw new Error("GitHub release has no valid version tag");
                    }
                    const releaseUrl = new URL(release.html_url);
                    if (
                        releaseUrl.protocol !== "https:" ||
                        releaseUrl.host !== "github.com" ||
                        !releaseUrl.pathname.startsWith(`/${UPDATE_REPOSITORY}/releases/`)
                    ) {
                        throw new Error("GitHub release URL is outside the configured repository");
                    }
                    const status = compareUpdateStatus(current, release.tag_name);
                    if (status === "latest") signale.info("UpdateChecker: Running latest version.");
                    else if (status === "dev") {
                        signale.info("UpdateChecker: Running an unreleased, development version.");
                    } else {
                        signale.info(`UpdateChecker: New version ${release.tag_name} available.`);
                    }
                    resolve({ status, tag: release.tag_name, url: releaseUrl.href });
                } catch (err) {
                    fail(err);
                }
            });
        });
        req.on("timeout", () => req.destroy(new Error("GitHub API request timed out")));
        req.on("error", fail);
    });
});

// geo: the MaxMind reader lives in lib/geoLookup.js (main side). The
// lookup returns the record's location (or null), exactly what the
// renderer consumed via `lookup.get(ip).location` (§2.12).
handle(ipc, "edex:geo:lookup", async (e, ip) => {
    // GeoIP opt-out (Phase 12a): no lookup, and crucially no
    // database download, when disabled in settings.
    if (readSettingsSync().geoIpLookup === false) return null;
    // IPv4 and IPv6 both occur (the external-IP service returns
    // whichever family the connection used). Private/invalid input
    // has no MaxMind record: return null quietly instead of rejecting
    // — netstat polls this and a rejection spammed the log every
    // cycle on a real machine (Phase 7).
    if (!isPublicIp(ip)) return null;
    const record = await geoLookup.lookup(ip).catch(() => null);
    return record && record.location ? record.location : null;
});
// When GeoIP is disabled, report "ready" so netstat does not wait
// forever for a database that will never load (lookup returns null).
handle(ipc, "edex:geo:ready", () => readSettingsSync().geoIpLookup === false || geoLookup.isReady());

// net: mirrors Netstat (renderer) — same myexternalip.com request and
// TCP-connect ping with process.hrtime(), same 1900ms timeout.
// Phase 10a: localAddress must be one of this machine's interface
// addresses, the external-IP response is status/size validated, and
// ping may only target the configured pingAddr (or the default) on
// port 80 — it is a connectivity check, not a LAN probe.
const netHttpsAgent = new https.Agent({ keepAlive: false, maxSockets: 10 });
function requireLocalAddress(localAddress) {
    if (typeof localAddress !== "string" || net.isIP(localAddress) === 0) {
        reject("localAddress must be an IP address");
    }
    const known = Object.values(os.networkInterfaces())
        .flat()
        .some((iface) => iface && iface.address === localAddress);
    if (!known) reject("localAddress is not a local interface address");
    return localAddress;
}
handle(ipc, "edex:net:getExternalIp", async (e, localAddress) => {
    if (readSettingsSync().externalIpLookup === false) {
        reject("external IP lookup disabled in settings");
    }
    requireLocalAddress(localAddress);
    return new Promise((resolve, rejectPromise) => {
        const req = https.get(
            {
                host: "myexternalip.com",
                port: 443,
                path: "/json",
                localAddress,
                agent: netHttpsAgent,
                timeout: 5000,
            },
            (res) => {
                if (res.statusCode !== 200) {
                    res.resume();
                    rejectPromise(new Error(`myexternalip.com returned HTTP ${res.statusCode}`));
                    return;
                }
                const chunks = [];
                let size = 0;
                res.on("data", (chunk) => {
                    size += chunk.length;
                    if (size > 64 * 1024) {
                        req.destroy(new Error("external IP response too large"));
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on("end", () => {
                    try {
                        const ip = JSON.parse(Buffer.concat(chunks).toString("utf-8")).ip;
                        if (typeof ip !== "string" || net.isIP(ip) === 0) {
                            throw new Error("external IP response is not an IP address");
                        }
                        resolve(ip);
                    } catch (err) {
                        rejectPromise(err);
                    }
                });
            }
        );
        req.on("timeout", () => req.destroy(new Error("external IP request timed out")));
        req.on("error", rejectPromise);
    });
});
handle(ipc, "edex:net:ping", async (e, target, port, localAddress) => {
    const configured = readSettingsSync().pingAddr || "1.1.1.1";
    if (target !== configured && target !== "1.1.1.1") {
        reject("ping target must be the configured pingAddr");
    }
    if (port !== 80) reject("ping port must be 80");
    requireLocalAddress(localAddress);
    const family = net.isIP(target) || net.isIP(localAddress);
    return new Promise((resolve, rejectPromise) => {
        const s = new net.Socket();
        const start = process.hrtime();
        s.connect({ port, host: target, localAddress, family }, () => {
            const timeArr = process.hrtime(start);
            resolve((timeArr[0] * 1e9 + timeArr[1]) / 1e6);
            s.destroy();
        });
        s.on("error", (err) => {
            s.destroy();
            rejectPromise(err);
        });
        s.setTimeout(1900, () => {
            s.destroy();
            rejectPromise(new Error("Socket timeout"));
        });
    });
});

// fs: directory listing / watching / read / write for the filesystem
// browser, capability-checked in main (lib/fsCapabilities.js).
// Reads/opens are limited to entries a listing displayed (or granted
// config files); writes only to the exact file previously read as
// text (the editor save). Size caps keep a huge file from freezing
// the renderer or main.
const MAX_LIST_ENTRIES = 20000;
const MAX_TEXT_FILE_BYTES = 10 * 1024 * 1024;
const MAX_BINARY_FILE_BYTES = 256 * 1024 * 1024;
let fsWatcher = null;
handle(ipc, "edex:fs:grantMount", async (e, dirPath) => {
    const resolved = requireAbsolutePath(dirPath, "grantMount dirPath");
    refreshMountRoots();
    // Phase 12a: the bridge call carries no proof of a disk-view
    // click, so granting a mount not already covered by a root
    // ("/" included) needs the main-side dialog. Disk-view browsing
    // still works: pick mount -> Allow -> listing is granted.
    const verdict = fsCaps.mountGrantVerdict(resolved);
    if (!verdict.known) {
        reject("grantMount denied: not a known mount root");
    }
    if (
        verdict.needsConfirmation &&
        !(await confirmInMain(
            "Allow browsing this mount?",
            `The UI requested filesystem access to ${resolved}. Entries you open there become readable in the file browser.`
        ))
    ) {
        reject("grantMount cancelled by user");
    }
    if (!fsCaps.grantMount(resolved, true)) {
        reject("grantMount denied: not a known mount root");
    }
    return true;
});
handle(ipc, "edex:fs:listDir", async (e, dirPath) => {
    const resolved = requireAbsolutePath(dirPath, "listDir dirPath");
    refreshMountRoots();
    const verdict = fsCaps.canList(resolved);
    if (!verdict.ok) reject("listDir denied: directory was not opened in the file browser");
    const entries = await fs.promises.readdir(resolved, { withFileTypes: true });
    if (entries.length > MAX_LIST_ENTRIES) {
        reject(`listDir denied: directory has more than ${MAX_LIST_ENTRIES} entries`);
    }
    const out = await Promise.all(
        entries.map(async (entry) => {
            const full = path.join(resolved, entry.name);
            let lstat;
            try {
                lstat = await fs.promises.lstat(full);
            } catch {
                return { name: entry.name, path: full, lstatFailed: true };
            }
            let targetIsDirectory = false;
            let targetIsFile = false;
            if (entry.isSymbolicLink()) {
                try {
                    const targetStat = await fs.promises.stat(full);
                    targetIsDirectory = targetStat.isDirectory();
                    targetIsFile = targetStat.isFile();
                } catch {
                    // Dangling symlink: keep lstat facts only.
                }
            }
            return {
                name: entry.name,
                path: full,
                isDirectory: entry.isDirectory(),
                isFile: entry.isFile() || targetIsFile,
                isSymbolicLink: entry.isSymbolicLink(),
                targetIsDirectory,
                size: lstat.size,
                mtimeMs: lstat.mtimeMs,
            };
        })
    );
    fsCaps.recordListing(resolved, out, verdict.grant);
    // Ancestor (display-only) listings leak no sizes/mtimes.
    return verdict.grant ? out : displayOnlyEntries(out);
});
handle(ipc, "edex:fs:watchDir", (e, dirPath) => {
    const resolved = requireAbsolutePath(dirPath, "watchDir dirPath");
    if (!fsCaps.canWatch(resolved)) reject("watchDir denied: directory was not opened in the file browser");
    if (fsWatcher) {
        try {
            fsWatcher.close();
        } catch {
            // Already closed.
        }
        fsWatcher = null;
    }
    fsWatcher = fs.watch(resolved, (eventType, filename) => {
        if (win && !win.isDestroyed()) {
            win.webContents.send("edex:fs:changed", eventType, filename ? String(filename).slice(0, 512) : null);
        }
    });
    // A watched directory being deleted/renamed emits 'error' on the
    // watcher; without a listener that crashes main. Notify the
    // renderer (it re-lists on the next tick) and drop the watcher.
    fsWatcher.on("error", (err) => {
        signale.warn(`Filesystem watcher error: ${err.message}`);
        if (fsWatcher) {
            try {
                fsWatcher.close();
            } catch {
                // Already closed.
            }
            fsWatcher = null;
        }
        if (win && !win.isDestroyed()) win.webContents.send("edex:fs:changed", "rename", null);
    });
    return true;
});
handle(ipc, "edex:fs:unwatch", () => {
    if (fsWatcher) {
        try {
            fsWatcher.close();
        } catch {
            // Already closed.
        }
        fsWatcher = null;
    }
    return true;
});
handle(ipc, "edex:fs:exists", async (e, targetPath) => {
    const resolved = requireAbsolutePath(targetPath, "exists path");
    refreshMountRoots();
    if (!fsCaps.canExists(resolved)) return false;
    try {
        await fs.promises.access(resolved);
        return true;
    } catch {
        return false;
    }
});
async function readCappedFile(resolved, maxBytes, encoding) {
    const stat = await fs.promises.stat(resolved);
    if (!stat.isFile()) reject("readFile denied: not a regular file");
    if (stat.size > maxBytes) reject(`readFile denied: file is larger than ${maxBytes} bytes`);
    return encoding ? fs.promises.readFile(resolved, encoding) : fs.promises.readFile(resolved);
}
handle(ipc, "edex:fs:readFile", async (e, targetPath, encoding) => {
    const resolved = requireAbsolutePath(targetPath, "readFile path");
    const enc = encoding === undefined ? "utf-8" : encoding;
    if (enc !== "utf-8" && enc !== "ascii" && enc !== "latin1")
        reject("readFile encoding must be utf-8, ascii or latin1");
    if (!fsCaps.canRead(resolved)) reject("readFile denied: file was not listed in the file browser");
    const data = await readCappedFile(resolved, MAX_TEXT_FILE_BYTES, enc);
    fsCaps.recordRead(resolved);
    return data;
});
handle(ipc, "edex:fs:readFileBytes", async (e, targetPath) => {
    const resolved = requireAbsolutePath(targetPath, "readFileBytes path");
    if (!fsCaps.canRead(resolved)) reject("readFileBytes denied: file was not listed in the file browser");
    return readCappedFile(resolved, MAX_BINARY_FILE_BYTES, null);
});
handle(ipc, "edex:fs:writeFile", async (e, targetPath, content) => {
    const resolved = requireAbsolutePath(targetPath, "writeFile path");
    if (typeof content !== "string") reject("writeFile content must be a string");
    if (Buffer.byteLength(content, "utf-8") > MAX_TEXT_FILE_BYTES) {
        reject(`writeFile denied: content is larger than ${MAX_TEXT_FILE_BYTES} bytes`);
    }
    if (!fsCaps.canWrite(resolved)) {
        reject("writeFile denied: only a file previously opened in the editor can be saved");
    }
    if (
        fsCaps.requiresWriteConfirmation(resolved) &&
        !(await confirmInMain("Allow writing this config file?", resolved))
    ) {
        reject("writeFile cancelled by user");
    }
    await fs.promises.writeFile(resolved, content, "utf-8");
    return true;
});
handle(ipc, "edex:fs:getParentDir", (e, targetPath) =>
    path.dirname(requireAbsolutePath(targetPath, "getParentDir path"))
);
handle(ipc, "edex:fs:resolvePath", (e, base, ...parts) => {
    requireAbsolutePath(base, "resolvePath base");
    if (parts.length > 16) reject("resolvePath accepts at most 16 parts");
    for (const part of parts) {
        if (typeof part !== "string" || part.length > 4096) {
            reject("resolvePath parts must be strings of at most 4096 characters");
        }
    }
    return path.resolve(base, ...parts);
});
handle(ipc, "edex:fs:lookupMime", (e, ext) => {
    if (typeof ext !== "string" || ext.length > 64) reject("lookupMime ext must be a string of at most 64 characters");
    return mime.lookup(ext) || false;
});
handle(ipc, "edex:fs:getMimeCharset", (e, type) => {
    if (typeof type !== "string" || type.length > 1024)
        reject("getMimeCharset type must be a string of at most 128 characters");
    return mime.charset(type) || false;
});

// Unset proxy env variables to avoid connection problems on the internal websockets
// See #222
if (process.env.http_proxy) delete process.env.http_proxy;
if (process.env.https_proxy) delete process.env.https_proxy;

// Bypass GPU acceleration blocklist, trading a bit of stability for a great deal of performance, mostly on Linux
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-video-decode");

// Fix userData folder not setup on Windows
try {
    fs.mkdirSync(app.getPath("userData"));
    signale.info(`Created config dir at ${app.getPath("userData")}`);
} catch {
    signale.info(`Base config dir is ${app.getPath("userData")}`);
}
// Create default settings file
if (!fs.existsSync(settingsFile)) {
    writeFileAtomicSync(settingsFile, JSON.stringify(defaultSettings(), "", 4));
    signale.info(`Default settings written to ${settingsFile}`);
}
// Create default shortcuts file
if (!fs.existsSync(shortcutsFile)) {
    writeFileAtomicSync(
        shortcutsFile,
        JSON.stringify(
            [
                { type: "app", trigger: "Ctrl+Shift+C", action: "COPY", enabled: true },
                { type: "app", trigger: "Ctrl+Shift+V", action: "PASTE", enabled: true },
                { type: "app", trigger: "Ctrl+Tab", action: "NEXT_TAB", enabled: true },
                { type: "app", trigger: "Ctrl+Shift+Tab", action: "PREVIOUS_TAB", enabled: true },
                { type: "app", trigger: "Ctrl+X", action: "TAB_X", enabled: true },
                { type: "app", trigger: "Ctrl+Shift+S", action: "SETTINGS", enabled: true },
                { type: "app", trigger: "Ctrl+Shift+K", action: "SHORTCUTS", enabled: true },
                { type: "app", trigger: "Ctrl+Shift+F", action: "FUZZY_SEARCH", enabled: true },
                { type: "app", trigger: "Ctrl+Shift+L", action: "FS_LIST_VIEW", enabled: true },
                { type: "app", trigger: "Ctrl+Shift+H", action: "FS_DOTFILES", enabled: true },
                { type: "app", trigger: "Ctrl+Shift+P", action: "KB_PASSMODE", enabled: true },
                { type: "app", trigger: "Ctrl+Shift+I", action: "DEV_DEBUG", enabled: false },
                { type: "app", trigger: "Ctrl+Shift+F5", action: "DEV_RELOAD", enabled: true },
                { type: "shell", trigger: "Ctrl+Shift+Alt+Space", action: "neofetch", linebreak: true, enabled: false },
            ],
            "",
            4
        )
    );
    signale.info(`Default keymap written to ${shortcutsFile}`);
}
//Create default window state file
if (!fs.existsSync(lastWindowStateFile)) {
    writeFileAtomicSync(
        lastWindowStateFile,
        JSON.stringify(
            {
                useFullscreen: true,
            },
            "",
            4
        )
    );
    signale.info(`Default last window state written to ${lastWindowStateFile}`);
}

// Config files exist now: capture their realpaths as protected.
fsCaps.protectFile(settingsFile);
fsCaps.protectFile(shortcutsFile);

// Version history logging, deferred until after window creation
// with the asset mirror (Phase 12b): nothing reads it during boot,
// so neither its read nor its write belongs on the pre-window path.
function recordVersionHistory() {
    const versionHistoryPath = path.join(app.getPath("userData"), "versions_log.json");
    fs.promises
        .readFile(versionHistoryPath, "utf-8")
        .then((raw) => {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
        })
        .catch(() => ({}))
        .then((versionHistory) => {
            const version = app.getVersion();
            if (!versionHistory[version] || typeof versionHistory[version] !== "object") {
                versionHistory[version] = { firstSeen: Date.now(), lastSeen: Date.now() };
            } else {
                versionHistory[version].lastSeen = Date.now();
            }
            return writeFileAtomic(versionHistoryPath, JSON.stringify(versionHistory, 0, 2));
        })
        .catch(() => {});
}

function createWindow(settings) {
    signale.info("Creating window...");

    let display;
    if (!isNaN(settings.monitor)) {
        display = screen.getAllDisplays()[settings.monitor] || screen.getPrimaryDisplay();
    } else {
        display = screen.getPrimaryDisplay();
    }
    // Phase 8: do not derive the fullscreen size from reported
    // display geometry at all. bounds+1 (upstream) and workArea
    // (Phase 7) both overflowed the maintainer's Hyprland output — the
    // reported geometry there does not match the logical size the
    // compositor gives the window. For forced fullscreen, pass no
    // explicit geometry and let the compositor size the window; the
    // CSS layout then works from the real innerWidth/innerHeight.
    // Explicit workArea geometry remains for windowed modes only.
    // See src/lib/windowGeometry.js.
    signale.info(
        `Display bounds ${JSON.stringify(display.bounds)} workArea ${JSON.stringify(display.workArea)} ` +
            `size ${JSON.stringify(display.size)} workAreaSize ${JSON.stringify(display.workAreaSize)} ` +
            `scaleFactor ${display.scaleFactor}`
    );
    const geometry = planWindowGeometry(settings, display);
    win = new BrowserWindow({
        title: "eDEX-UI",
        ...(geometry.bounds || {}),
        show: false,
        resizable: true,
        movable: settings.allowWindowed || false,
        fullscreen: geometry.fullscreen,
        autoHideMenuBar: true,
        frame: settings.allowWindowed || false,
        backgroundColor: "#000000",
        webPreferences: {
            // DevTools only in source/dev runs, never packaged (Phase 11a).
            devTools: !app.isPackaged,
            preload: path.join(__dirname, "preload.js"),
            // FLIP (Phase 5a): the renderer is sandboxed and talks to
            // main only through the preload bridge (window.edex).
            // nodeIntegration and @electron/remote are gone.
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            // Throttling ON: every poll/chart/globe loop already
            // stops on document.hidden, so Chromium may also park
            // timers/rAF while hidden instead of waking them.
            backgroundThrottling: true,
            webSecurity: true,
            nodeIntegrationInSubFrames: false,
            allowRunningInsecureContent: false,
            experimentalFeatures: !app.isPackaged && settings.experimentalFeatures ? true : false,
        },
    });

    setAppWindow(win, signale);
    win.loadURL(pathToFileURL(path.join(__dirname, "ui.html")).href);

    signale.complete("Frontend window created!");
    bootTiming("window created");
    win.webContents.once("did-finish-load", () => bootTiming("frontend loaded (did-finish-load)"));
    win.show();
    let lastUseFullscreen = true;
    try {
        lastUseFullscreen = readJsonFile(lastWindowStateFile).useFullscreen !== false;
    } catch {
        // Broken window-state file: default to fullscreen.
    }
    if (settings.allowWindowed && !lastUseFullscreen) {
        win.setFullScreen(false);
    }

    // Phase 8: give the compositor a moment to configure the
    // fullscreen window before locking resizability — setResizable(false)
    // pins min/max size hints, which can freeze a not-yet-configured
    // window at the wrong size. Then log the actual geometry (hard
    // evidence for real-machine runs) and apply the no-WM fallback:
    // without a window manager, no-geometry fullscreen stays at
    // Electron's 800x600 default, so size from the work area then.
    const settleWindowGeometry = async () => {
        if (win.isDestroyed()) return;
        if (needsGeometryFallback(settings, display, win.getBounds())) {
            signale.warn(
                `Fullscreen window stuck at ${JSON.stringify(win.getBounds())} (no WM?); ` +
                    `sizing from workArea ${JSON.stringify(display.workArea)}`
            );
            win.setBounds(display.workArea);
        }
        if (!settings.allowWindowed) win.setResizable(false);
        let inner = "unavailable";
        try {
            inner = JSON.stringify(
                await win.webContents.executeJavaScript("[innerWidth, innerHeight, devicePixelRatio]")
            );
        } catch {
            // Renderer not ready yet; the bounds line still counts.
        }
        signale.info(
            `Window bounds ${JSON.stringify(win.getBounds())} contentBounds ${JSON.stringify(win.getContentBounds())} ` +
                `fullscreen ${win.isFullScreen()} inner [width,height,devicePixelRatio] ${inner}`
        );
    };
    if (settings.forceFullscreen && !settings.allowWindowed) {
        setTimeout(settleWindowGeometry, 1200);
    } else {
        if (!settings.allowWindowed) win.setResizable(false);
        win.webContents.once("did-finish-load", settleWindowGeometry);
    }

    // Forward window events the renderer listens to via window.edex
    // (preload subscriptions): the 16:9 resize loop and the
    // leave-full-screen handler. Registered here, next to the window.
    win.on("resize", () => {
        if (!win.webContents.isDestroyed()) win.webContents.send("edex:window:resize", win.getSize());
    });
    win.on("leave-full-screen", () => {
        if (!win.webContents.isDestroyed()) win.webContents.send("edex:window:leave-full-screen");
    });

    signale.watch("Waiting for frontend connection...");
}

async function initApp() {
    // The UI needs no web permissions (media/geolocation/etc.):
    // deny everything instead of inheriting Electron defaults.
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    signale.pending(`Loading settings file...`);
    const settings = loadSettings();
    // Phase 8: one-time migration of the old config-dir cwd default
    // to the home directory. Runs before settings.shell is resolved
    // to an absolute path, so the write-back keeps the user's shell
    // name. A deliberately set cwd is never touched.
    if (migrateSettingsCwd(settings, app.getPath("userData"), os.homedir())) {
        writeFileAtomicSync(settingsFile, JSON.stringify(settings, "", 4));
        signale.info(`Migrated settings cwd from config dir to home directory: ${settings.cwd}`);
    }
    signale.pending(`Resolving shell path...`);
    settings.shell = await which(settings.shell).catch(async () => {
        const fallback = process.platform === "win32" ? "powershell.exe" : "bash";
        signale.warn(`Configured shell not found; falling back to ${fallback}.`);
        return which(fallback);
    });
    signale.info(`Shell found at ${settings.shell}`);
    signale.success(`Settings loaded!`);

    const cwdStat = await fs.promises.stat(settings.cwd).catch(() => null);
    if (!cwdStat || !cwdStat.isDirectory()) {
        signale.warn(`Configured cwd ${settings.cwd} is not an existing directory; starting in home directory.`);
        settings.cwd = os.homedir();
    }
    // cwd grants: the terminal directory is a user-action trail
    // (typed `cd`), so each cwd becomes an FS seed root. grantRoot
    // refuses the filesystem root and sensitive dirs; roots are
    // never revoked within a run (multiple tabs, Phase 12a).
    fsCaps.grantRoot(settings.cwd);

    // See #366. shell-env 4 is ESM-only with named exports only
    // (no default export): `shellEnv`, not the 3.x default call.
    // Phase 10b: start it now, create the window while it runs, and
    // only await it when the terminal actually needs the env.
    const cleanEnvPromise = import("shell-env")
        .then(({ shellEnv }) => shellEnv(settings.shell))
        .catch((err) => {
            signale.warn(`Could not read shell environment (${err.message}); using process environment.`);
            return { ...process.env };
        });

    // Support for multithreaded systeminformation calls (workers fork
    // lazily on first use, so this no longer blocks startup).
    signale.pending("Starting multithreaded calls controller...");
    require("./_multithread.js");

    // settings.port may be taken by another process (Phase 12a):
    // probe before the window exists so getAppInfo carries the
    // actual port, and fall back to the next free one instead of a
    // silently dead terminal. settings.json keeps the user's port.
    const configuredPort = Number(settings.port) || 3000;
    actualTerminalPort = await findFreePort(configuredPort);
    if (actualTerminalPort === null) {
        throw new Error(
            `No free terminal port in ${configuredPort}-${configuredPort + 99}; ` +
                'free one or change "port" in settings.json.'
        );
    }
    if (actualTerminalPort !== configuredPort) {
        signale.warn(
            `Terminal port ${configuredPort} is in use; using ${actualTerminalPort} for this session ` +
                "(settings.json unchanged)."
        );
    }

    createWindow(settings);

    // Deferred pre-window work (Phase 12b): asset mirror + version
    // history run async now that the window exists; the renderer's
    // theme fetch awaits the mirror via the bridge handlers.
    startAssetMirror();
    recordVersionHistory();

    const cleanEnv = await cleanEnvPromise;

    Object.assign(
        cleanEnv,
        {
            TERM: "xterm-256color",
            COLORTERM: "truecolor",
            TERM_PROGRAM: "eDEX-UI",
            TERM_PROGRAM_VERSION: app.getVersion(),
        },
        settings.env
    );

    signale.pending(`Creating new terminal process on port ${actualTerminalPort}`);
    tty = new Terminal({
        role: "server",
        shell: settings.shell,
        params: settings.shellArgs,
        cwd: settings.cwd,
        env: cleanEnv,
        port: actualTerminalPort,
        onCwdChange: (cwd) => fsCaps.grantRoot(cwd),
    });
    terminalRegistry.set(tty.port, tty);
    signale.success(`Terminal back-end initialized!`);
    tty.onclosed = (code, signal) => {
        tty.ondisconnected = () => {};
        signale.complete("Terminal exited", code, signal);
        app.quit();
    };
    tty.onopened = () => {
        signale.success("Connected to frontend!");
        bootTiming("terminal connected");
        bootTiming("terminal usable");
        signale.timeEnd("Startup");
    };
    tty.onresized = (cols, rows) => {
        signale.info("Resized TTY to ", cols, rows);
    };
    tty.ondisconnected = () => {
        signale.error("Lost connection to frontend");
        signale.watch("Waiting for frontend connection...");
    };

    // Support for more terminals, used for creating tabs (currently limited to 4 extra terms)
    extraTtys = {};
    const basePort = actualTerminalPort + 2;

    for (let i = 0; i < 4; i++) {
        extraTtys[basePort + i] = null;
    }

    handle(ipc, "edex:terminal:spawn", async () => {
        // Reserve a slot, probe its port, spawn. Any failure gives
        // the slot back (Phase 12a): a synchronous Terminal throw or
        // a busy port used to leak the {} placeholder, and four
        // failures permanently killed tab creation.
        const triedBusy = new Set();
        for (;;) {
            const port = reserveExtraTerminalSlot(extraTtys, triedBusy);
            if (port === null) {
                signale.error("TTY spawn denied (Reason: exceeded max TTYs number)");
                return { ok: false, error: "max number of ttys reached" };
            }
            if (!(await isPortFree(port))) {
                releaseExtraTerminalSlot(extraTtys, port);
                triedBusy.add(port);
                signale.warn(`Extra TTY port ${port} is in use; trying the next slot.`);
                continue;
            }
            signale.pending(`Creating new TTY process on port ${port}`);
            let term;
            try {
                term = new Terminal({
                    role: "server",
                    shell: settings.shell,
                    params: settings.shellArgs,
                    cwd: tty.tty._cwd || settings.cwd,
                    env: cleanEnv,
                    port,
                    onCwdChange: (cwd) => fsCaps.grantRoot(cwd),
                });
            } catch (err) {
                releaseExtraTerminalSlot(extraTtys, port);
                signale.error(`TTY spawn failed on port ${port}: ${err.message}`);
                return { ok: false, error: `terminal spawn failed: ${err.message}` };
            }
            terminalRegistry.set(term.port, term);
            signale.success(`New terminal back-end initialized at ${port}`);
            term.onclosed = (code, signal) => {
                term.ondisconnected = () => {};
                term.close();
                terminalRegistry.delete(term.port);
                signale.complete(`TTY exited at ${port}`, code, signal);
                extraTtys[term.port] = null;
                term = null;
            };
            term.onopened = (pid) => {
                signale.success(`TTY ${port} connected to frontend (process PID ${pid})`);
            };
            term.onresized = () => {};
            term.ondisconnected = () => {
                term.onclosed = () => {};
                term.close();
                terminalRegistry.delete(term.port);
                extraTtys[term.port] = null;
                term = null;
            };

            extraTtys[port] = term;
            return { ok: true, port };
        }
    });

    // Backend support for theme and keyboard hotswitch (bridge: settings
    // namespace; the old ipc.on/send channels are gone with the flip).
    let themeOverride = null;
    let kbOverride = null;
    handle(ipc, "edex:settings:getThemeOverride", () => themeOverride);
    handle(ipc, "edex:settings:getKbOverride", () => kbOverride);
    handle(ipc, "edex:settings:setThemeOverride", (e, name) => {
        if (name !== null) requireName(name, "theme override name");
        themeOverride = name;
        return true;
    });
    handle(ipc, "edex:settings:setKbOverride", (e, name) => {
        if (name !== null) requireName(name, "keyboard override name");
        kbOverride = name;
        return true;
    });
}

// Startup must never hang silently (Phase 10a): any init failure is
// fatal, shown to the user, and exits instead of leaving a black
// window with an unhandled rejection.
app.whenReady()
    .then(initApp)
    .catch((err) => {
        signale.fatal(err);
        dialog.showErrorBox("eDEX-UI failed to start", err.message || String(err));
        app.exit(1);
    });

app.on("web-contents-created", (e, contents) => {
    // Prevent creating more than one window
    contents.setWindowOpenHandler(({ url }) => {
        try {
            shell.openExternal(requireHttpUrl(url));
        } catch {
            signale.warn(`Blocked window.open to non-http(s) URL: ${String(url).slice(0, 256)}`);
        }
        return { action: "deny" };
    });

    // Prevent loading something else than the UI
    contents.on("will-navigate", (e, url) => {
        if (url !== contents.getURL()) e.preventDefault();
    });
});

app.on("window-all-closed", () => {
    signale.info("All windows closed");
    app.quit();
});

app.on("before-quit", () => {
    if (typeof tty !== "undefined" && tty) tty.close();
    if (typeof extraTtys !== "undefined" && extraTtys) {
        Object.keys(extraTtys).forEach((key) => {
            if (extraTtys[key] !== null && typeof extraTtys[key].close === "function") {
                extraTtys[key].close();
            }
        });
    }
    signale.complete("Shutting down...");
});
