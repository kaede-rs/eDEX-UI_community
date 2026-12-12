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
/** @type {any} */ let win;
/** @type {any} */ let tty;
/** @type {any} */ let extraTtys;

// Dialog + teardown + exit exactly once: a second exception
// during teardown (or a placeholder extra-tty slot with no close)
// must not stack error dialogs or keep the crashed process alive.
let uncaughtHandled = false;
process.on("uncaughtException", (e) => {
    if (uncaughtHandled) {
        try {
            signale.fatal(e);
        } finally {
            process.exit(1);
        }
    }
    uncaughtHandled = true;
    try {
        signale.fatal(e);
        dialog.showErrorBox("eDEX-UI Community crashed", e.message || "Cannot retrieve error message.");
        if (typeof tty !== "undefined" && tty) {
            tty.close();
        }
        if (typeof extraTtys !== "undefined" && extraTtys) {
            Object.keys(extraTtys).forEach((key) => {
                if (extraTtys[key] !== null && typeof extraTtys[key].close === "function") {
                    extraTtys[key].close();
                }
            });
        }
    } finally {
        process.exit(1);
    }
});

signale.start(`Starting eDEX-UI Community v${app.getVersion()}`);
signale.info(`With Node ${process.versions.node} and Electron ${process.versions.electron}`);
signale.info(`Renderer is Chrome ${process.versions.chrome}`);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
    signale.fatal("Error: Another instance of eDEX is already running. Cannot proceed.");
    app.exit(1);
}

// Second launch: focus/restore the existing window instead of the
// new process dying silently behind it.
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
const which = require("which");
const { validateSettings, normalizeEnv, normalizeShellArgs } = require("./lib/validateSettings.js");
const { handle, on, setAppWindow } = require("./lib/ipcGuard.js");
const { FsCapabilities } = require("./lib/fsCapabilities.js");
const { ConfirmQueue } = require("./lib/confirmQueue.js");
const { registerApp } = require("./bridge/app.js");
const { registerFs } = require("./bridge/fs.js");
const { registerNet } = require("./bridge/net.js");
const { registerGeo } = require("./bridge/geo.js");
const { registerUpdate } = require("./bridge/update.js");
const { registerShell, requireHttpUrl } = require("./bridge/shell.js");
const { registerClipboard } = require("./bridge/clipboard.js");
const { registerShortcuts } = require("./bridge/shortcuts.js");
const { registerWindow } = require("./bridge/window.js");
const { registerLog } = require("./bridge/log.js");
const { registerTerminal, registerTerminalSpawn, terminalRegistry } = require("./bridge/terminal.js");
const { registerAssets } = require("./bridge/assets.js");
const { registerSettings, registerSettingsOverrides } = require("./bridge/settings.js");
const { mirrorAssetsAsync } = require("./lib/assetMirror.js");
const { planWindowGeometry, needsGeometryFallback } = require("./lib/windowGeometry.js");
const { migrateSettingsCwd } = require("./lib/migrateCwd.js");
const { migrateUserData } = require("./lib/migrateUserData.js");
const { defaultSettings } = require("./lib/bootDefaults.js");
const { writeFileAtomicSync, writeFileAtomic } = require("./lib/atomicWrite.js");
const { findFreePort, attemptPorts } = require("./lib/portProbe.js");
// Actual main-terminal port after the availability probe/fallback;
// null until initApp chooses it, before createWindow,
// so the renderer's getAppInfo always carries the real port.
/** @type {number | null} */
let actualTerminalPort = null;
// file-icons.json is 3.1MB: load lazily on first use, not at boot.
/** @type {any} */
let matchIcon = null;
/** @type {any} */
let fileIcons = null;
function loadFileIcons() {
    if (!fileIcons) {
        matchIcon = /** @type {any} */ (require("./assets/misc/file-icons-match.js"));
        fileIcons = require("./assets/icons/file-icons.json");
    }
    return fileIcons;
}
// Boot timing origin is process start (process.uptime), not this
// script's first lines: Electron init + the requires above are part
// of the blank interval the user sees, and the old Date.now() origin
// hid them. "terminal usable" is the socket connect
// while the shell is still invisible; the renderer reports
// "terminal visible + focused" separately when initUI reveals and
// focuses it seconds later.
function bootTiming(label, atMs) {
    // atMs: renderer events converted onto this clock by the
    // bridge (timeOrigin + performance.now); default is now.
    const ms = typeof atMs === "number" && Number.isFinite(atMs) ? atMs : process.uptime() * 1000;
    signale.info(`Boot timing: ${label} at +${Math.round(ms)}ms`);
}
bootTiming("main script loaded");
const Terminal = /** @type {any} */ (require("./classes/terminal.class.js").Terminal);

// Path constants up front: handlers below reference them, and
// reading order should not require hunting hundreds of lines down.
const settingsFile = path.join(app.getPath("userData"), "settings.json");
const shortcutsFile = path.join(app.getPath("userData"), "shortcuts.json");
const lastWindowStateFile = path.join(app.getPath("userData"), "lastWindowState.json");
const versionsLogFile = path.join(app.getPath("userData"), "versions_log.json");
const themesDir = path.join(app.getPath("userData"), "themes");
const innerThemesDir = path.join(__dirname, "assets/themes");
const kblayoutsDir = path.join(app.getPath("userData"), "keyboards");
const innerKblayoutsDir = path.join(__dirname, "assets/kb_layouts");
const fontsDir = path.join(app.getPath("userData"), "fonts");
const innerFontsDir = path.join(__dirname, "assets/fonts");

// Asset mirror (themes/keyboards/fonts into userData) runs async
// after window creation: it used to hash/copy
// synchronously before app.whenReady, blocking first paint ~98ms
// on a fresh install. The theme/keyboard bridge handlers await
// this promise, so a fresh install still gets its theme, layout
// and fonts (fonts load from fontsDir after getTheme resolves).
// Settings/shortcuts/window-state creation stays synchronous and
// pre-window: loadSettings and the FS protected-file capture need
// those files to exist before initApp runs.
/** @type {(value?: void) => void} */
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
        .catch((err) => signale.warn(`Asset mirror failed: ${err instanceof Error ? err.message : String(err)}`))
        .finally(() => resolveMirrorReady());
}

// --- eDEX bridge: main side of the `window.edex` preload API ---
// The renderer talks to main only through contextBridge. Handlers live
// in src/bridge/<namespace>.js and register against the shared ctx
// below; keep them thin and validating: every argument crossing IPC
// is untrusted renderer input. Spawn/override handlers register from
// initApp once terminal/settings state exists.

function readJsonFile(filePath) {
    return JSON.parse(fs.readFileSync(filePath, { encoding: "utf-8" }));
}

function readSettingsSync() {
    return loadSettings();
}

// Bridge rule (§1.2 rule 4): validation failures are rejected with a plain
// error and logged via signale.warn — never silently coerced.
/** @returns {never} */
function reject(message) {
    signale.warn(`Bridge validation: ${message}`);
    throw new Error(message);
}

// Main-side confirmation for persistence-affecting bridge writes:
// renderer script is shell-equivalent, so changing
// shell/env, adding shell shortcuts, or writing dotfiles prompts
// here, where renderer content cannot fake the answer. Default is
// Cancel. Ordinary settings saves never reach this.
// Serialized/coalesced/rate-limited (lib/confirmQueue.js):
// renderer-triggered prompts must not stack modal dialogs.
const confirmQueue = new ConfirmQueue(async (title, detail) => {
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
});

function confirmInMain(title, detail) {
    return confirmQueue.confirm(title, detail);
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

// Semantic settings checks that need the filesystem:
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

// Load settings.json without ever hanging startup: a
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
        signale.warn(
            `Could not read settings file (${err instanceof Error ? err.message : String(err)}); using default settings.`
        );
        return defaults;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        signale.warn("Settings file is not a JSON object; using default settings.");
        return defaults;
    }
    const settings = /** @type {any} */ ({ ...defaults });
    for (const [key, value] of Object.entries(parsed)) {
        try {
            validateSettings({ [key]: value });
            settings[key] = value;
        } catch (err) {
            signale.warn(`Ignoring invalid setting ${key}: ${err instanceof Error ? err.message : String(err)}`);
        }
    }
    try {
        settings.env = normalizeEnv(settings.env);
    } catch (err) {
        signale.warn(`Ignoring invalid settings.env: ${err instanceof Error ? err.message : String(err)}`);
        settings.env = {};
    }
    try {
        settings.shellArgs = normalizeShellArgs(settings.shellArgs);
    } catch (err) {
        signale.warn(`Ignoring invalid settings.shellArgs: ${err instanceof Error ? err.message : String(err)}`);
        settings.shellArgs = [];
    }
    return settings;
}

function getWin() {
    if (!win || win.isDestroyed()) throw new Error("window not created yet");
    return win;
}

// Filesystem capabilities (lib/fsCapabilities.js): main
// tracks seed roots, cwd grants, browsed dirs, listed entries
// and read files. Renderer-chosen roots no longer grant
// anything by themselves.
// Seed roots are only the userData themes/keyboards/fonts
// subdirs — NOT userData itself (its listing is display-only
// unless a cwd grant covers it) and NOT the whole home
// directory. The terminal cwd is granted in initApp and on
// every cwd change (capped, oldest revoked); mounts grant
// nothing until picked in the disk view.
const fsCaps = new FsCapabilities({
    seedRoots: [themesDir, kblayoutsDir, fontsDir],
    // Main-owned config is never readable/writable via
    // the FS bridge (any platform); getSettings/saveSettings are
    // the only path, and shell/env changes there prompt with a diff.
    protectedFiles: [settingsFile, shortcutsFile],
    // Window state / version history: main-only, sealed even
    // from external-editor open; the renderer never writes them
    // through the bridge (window state goes via its own handler).
    sealedFiles: [lastWindowStateFile, versionsLogFile],
    // Theme/keyboard/font files are persistence: bridge writes
    // there prompt in main on every platform (reads stay open
    // so the editor UX for custom themes keeps working).
    protectedDirs: [themesDir, kblayoutsDir, fontsDir],
});

// Shared context for the bridge namespace modules in src/bridge/:
// stateful main-process objects and helpers the handlers close
// over. Stateless dependencies (node builtins, lib/ modules) are
// required directly by each bridge module. win/matchIcon/
// actualTerminalPort are getters because they are assigned after
// the handlers register. The typedef is the contract: bridge
// modules destructure only what they use, and checkJs verifies
// the shape at this construction site.
/**
 * @typedef {Object} BridgeContext
 * @property {import("electron").IpcMain} ipc
 * @property {Function} handle sender/payload-guarded ipcMain.handle
 * @property {Function} on sender/payload-guarded ipcMain.on
 * @property {any} signale logger
 * @property {import("electron").App} app
 * @property {import("electron").Screen} screen
 * @property {import("electron").Shell} shell
 * @property {import("electron").Clipboard} clipboard
 * @property {import("electron").GlobalShortcut} globalShortcut
 * @property {string} srcDir
 * @property {string} settingsFile
 * @property {string} userDataDir
 * @property {string} shortcutsFile
 * @property {string} lastWindowStateFile
 * @property {string} themesDir
 * @property {string} kblayoutsDir
 * @property {string} fontsDir
 * @property {Promise<void>} mirrorReady asset mirror completion
 * @property {() => any} loadFileIcons lazy file-icons.json loader
 * @property {any} matchIcon icon matcher (getter, lazy)
 * @property {import("electron").BrowserWindow | null} win (getter)
 * @property {number | null} actualTerminalPort (getter)
 * @property {(label: string, atMs?: number) => void} bootTiming
 * @property {(file: string) => any} readJsonFile
 * @property {() => any} readSettingsSync
 * @property {(message: string) => never} reject
 * @property {(title: string, detail: string) => Promise<boolean>} confirmInMain
 * @property {(value: unknown, name: string) => string} requireAbsolutePath
 * @property {(value: unknown, name: string) => string} requireName
 * @property {(settings: any) => any} validateSettingsSemantics
 * @property {(file: string, data: string) => void} writeFileAtomicSync
 * @property {() => import("electron").BrowserWindow} getWin
 * @property {any} fsCaps FsCapabilities instance
 */
/** @type {BridgeContext} */
const ctx = {
    ipc,
    handle,
    on,
    signale,
    app,
    screen,
    shell,
    clipboard,
    globalShortcut,
    srcDir: __dirname,
    settingsFile,
    userDataDir: app.getPath("userData"),
    shortcutsFile,
    lastWindowStateFile,
    themesDir,
    kblayoutsDir,
    fontsDir,
    mirrorReady,
    loadFileIcons,
    get matchIcon() {
        return matchIcon;
    },
    get win() {
        return win;
    },
    get actualTerminalPort() {
        return actualTerminalPort;
    },
    bootTiming,
    readJsonFile,
    readSettingsSync,
    reject,
    confirmInMain,
    requireAbsolutePath,
    requireName,
    validateSettingsSemantics,
    writeFileAtomicSync,
    getWin,
    fsCaps,
};

registerApp(ctx);

registerSettings(ctx);

registerAssets(ctx);

registerLog(ctx);

registerTerminal(ctx);

registerWindow(ctx);

registerShortcuts(ctx);

registerClipboard(ctx);

registerShell(ctx);

registerUpdate(ctx);

registerGeo(ctx);

registerNet(ctx);

registerFs(ctx);

// Unset proxy env variables to avoid connection problems on the internal websockets
// See #222
if (process.env.http_proxy) delete process.env.http_proxy;
if (process.env.https_proxy) delete process.env.https_proxy;

// Bypass GPU acceleration blocklist, trading a bit of stability for a great deal of performance, mostly on Linux
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-video-decode");

// Fork rename: productName changed, so userData moved. Carry
// settings/shortcuts/themes/keyboards/fonts over from the old
// eDEX-UI userData once, before default files are created below
// (their existence is the "already migrated / fresh install"
// signal). Never overwrites, never follows symlinks, and failure
// only logs (lib/migrateUserData.js).
migrateUserData(app.getPath("userData"), path.join(app.getPath("appData"), "eDEX-UI"), (message) =>
    signale.info(message)
);

// Fix userData folder not setup on Windows
try {
    fs.mkdirSync(app.getPath("userData"));
    signale.info(`Created config dir at ${app.getPath("userData")}`);
} catch {
    signale.info(`Base config dir is ${app.getPath("userData")}`);
}
// Create default settings file
if (!fs.existsSync(settingsFile)) {
    writeFileAtomicSync(settingsFile, JSON.stringify(defaultSettings(), null, 4));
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
            null,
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
            null,
            4
        )
    );
    signale.info(`Default last window state written to ${lastWindowStateFile}`);
}

// Config files exist now: capture their realpaths as protected.
fsCaps.protectFile(settingsFile);
fsCaps.protectFile(shortcutsFile);
fsCaps.sealFile(lastWindowStateFile);

// Version history logging, deferred until after window creation
// with the asset mirror: nothing reads it during boot,
// so neither its read nor its write belongs on the pre-window path.
function recordVersionHistory() {
    const versionHistoryPath = versionsLogFile;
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
            return writeFileAtomic(versionHistoryPath, JSON.stringify(versionHistory, null, 2));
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
    // Do not derive the fullscreen size from reported
    // display geometry at all. bounds+1 (upstream) and workArea
    // both overflowed the maintainer's Hyprland output — the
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
        title: "eDEX-UI Community",
        ...(geometry.bounds || {}),
        show: false,
        resizable: true,
        movable: settings.allowWindowed || false,
        fullscreen: geometry.fullscreen,
        autoHideMenuBar: true,
        frame: settings.allowWindowed || false,
        backgroundColor: "#000000",
        webPreferences: {
            // DevTools only in source/dev runs, never packaged.
            devTools: !app.isPackaged,
            preload: path.join(__dirname, "preload.js"),
            // FLIP: the renderer is sandboxed and talks to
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

    // Give the compositor a moment to configure the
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
    // One-time migration of the old config-dir cwd default
    // to the home directory. Runs before settings.shell is resolved
    // to an absolute path, so the write-back keeps the user's shell
    // name. A deliberately set cwd is never touched.
    if (migrateSettingsCwd(settings, app.getPath("userData"), os.homedir())) {
        writeFileAtomicSync(settingsFile, JSON.stringify(settings, null, 4));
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
    // (typed `cd`), so each cwd becomes an FS root. grantRoot
    // refuses the filesystem root and sensitive dirs, and caps
    // cwd roots at current + 4 recent (browsed dirs and seed
    // roots are unaffected).
    fsCaps.grantRoot(settings.cwd);

    // See #366. shell-env 4 is ESM-only with named exports only
    // (no default export): `shellEnv`, not the 3.x default call.
    // Start it now, create the window while it runs, and
    // only await it when the terminal actually needs the env.
    const cleanEnvPromise = import("shell-env")
        .then(({ shellEnv }) => shellEnv(settings.shell))
        .catch((err) => {
            signale.warn(
                `Could not read shell environment (${err instanceof Error ? err.message : String(err)}); using process environment.`
            );
            return { ...process.env };
        });

    // settings.port may be taken by another process:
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

    // Multithreaded systeminformation controller: required after
    // window creation (its systeminformation tree is ~720KB of
    // lib code) but synchronously, before the page can subscribe.
    // Workers fork lazily on first use.
    signale.pending("Starting multithreaded calls controller...");
    require("./_multithread.js");

    // Deferred pre-window work: asset mirror + version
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

    // The probe above and the bind here are a TOCTOU window:
    // another process can take the probed port in between. Await
    // the actual bind and retry the next ports (bounded) on
    // EADDRINUSE; the renderer re-reads getAppInfo on each connect
    // attempt, so it learns the port that finally bound.
    const mainPort = actualTerminalPort;
    const candidatePorts = Array.from({ length: 10 }, (_, i) => mainPort + i).filter((port) => port <= 65535);
    const bound = /** @type {any} */ (
        await attemptPorts(candidatePorts, async (port) => {
            signale.pending(`Creating new terminal process on port ${port}`);
            const candidate = new Terminal({
                role: "server",
                shell: settings.shell,
                params: settings.shellArgs,
                cwd: settings.cwd,
                env: cleanEnv,
                port,
                onCwdChange: (cwd) => fsCaps.grantRoot(cwd),
            });
            // A superseded candidate (bind conflict, being torn down
            // for the retry) must not quit the app when its shell dies.
            let superseded = false;
            candidate.onclosed = (code, signal) => {
                if (superseded) return;
                candidate.ondisconnected = () => {};
                signale.complete("Terminal exited", code, signal);
                app.quit();
            };
            try {
                await candidate.whenListening;
            } catch (err) {
                superseded = true;
                candidate.close();
                throw err;
            }
            return candidate;
        })
    );
    if (!bound.value) {
        throw new Error(
            `No free terminal port in ${candidatePorts[0]}-${candidatePorts[candidatePorts.length - 1]} ` +
                `(${bound.error ? bound.error.message : "all busy"}); ` +
                'free one or change "port" in settings.json, then restart eDEX-UI Community.'
        );
    }
    tty = bound.value;
    if (bound.port !== actualTerminalPort) {
        signale.warn(
            `Terminal port ${actualTerminalPort} was taken before bind; using ${bound.port} for this session ` +
                "(settings.json unchanged)."
        );
        actualTerminalPort = bound.port;
    }
    terminalRegistry.set(tty.port, tty);
    signale.success(`Terminal back-end initialized!`);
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
    const basePort = Number(actualTerminalPort) + 2;

    for (let i = 0; i < 4; i++) {
        extraTtys[basePort + i] = null;
    }

    registerTerminalSpawn(ctx, {
        Terminal,
        settings,
        cleanEnv,
        extraTtys,
        getMainTty: () => tty,
    });

    registerSettingsOverrides(ctx);
}

// Startup must never hang silently: any init failure is
// fatal, shown to the user, and exits instead of leaving a black
// window with an unhandled rejection.
app.whenReady()
    .then(initApp)
    .catch((err) => {
        signale.fatal(err);
        dialog.showErrorBox(
            "eDEX-UI Community failed to start",
            (err instanceof Error ? err.message : String(err)) || String(err)
        );
        app.exit(1);
    });

app.on("web-contents-created", (e, contents) => {
    // Prevent creating more than one window
    contents.setWindowOpenHandler(({ url }) => {
        try {
            shell.openExternal(requireHttpUrl(url, reject));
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
