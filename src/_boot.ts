import signale from "signale";
import {
    app,
    BrowserWindow,
    dialog,
    shell,
    clipboard,
    globalShortcut,
    screen,
    session,
    ipcMain as ipc,
} from "electron";
import * as path from "node:path";
import * as os from "node:os";
import { pathToFileURL } from "node:url";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import which from "which";
import { normalizeEnv, normalizeShellArgs } from "./lib/settingsNormalize.js";
import { settingSchemas, safeParseSetting } from "./lib/settingsSchema.js";
import type { SettingKey } from "./lib/settingsSchema.js";
import { handle, on, setAppWindow } from "./lib/ipcGuard.js";
import { FsCapabilities } from "./lib/fsCapabilities.js";
import { ConfirmQueue } from "./lib/confirmQueue.js";
import { registerApp } from "./bridge/app.js";
import { registerFs } from "./bridge/fs.js";
import { registerNet } from "./bridge/net.js";
import { registerGeo } from "./bridge/geo.js";
import { registerUpdate } from "./bridge/update.js";
import { registerShell, requireHttpUrl } from "./bridge/shell.js";
import { registerClipboard } from "./bridge/clipboard.js";
import { registerShortcuts } from "./bridge/shortcuts.js";
import { registerWindow } from "./bridge/window.js";
import { registerLog } from "./bridge/log.js";
import { registerTerminal, registerTerminalSpawn, terminalRegistry } from "./bridge/terminal.js";
import type { TerminalLike, TerminalSpawnDeps } from "./bridge/terminal.js";
import { registerAssets } from "./bridge/assets.js";
import { registerSettings, registerSettingsOverrides } from "./bridge/settings.js";
import type { BridgeContext, BridgeSettings } from "./bridge/context.js";
import { mirrorAssetsAsync } from "./lib/assetMirror.js";
import { planWindowGeometry, needsGeometryFallback } from "./lib/windowGeometry.js";
import { migrateSettingsCwd } from "./lib/migrateCwd.js";
import { migrateUserData } from "./lib/migrateUserData.js";
import { defaultSettings } from "./lib/bootDefaults.js";
import { DEFAULT_SHORTCUTS } from "./lib/shortcutsPolicy.js";
import { writeFileAtomicSync, writeFileAtomic } from "./lib/atomicWrite.js";
import { findFreePort, attemptPorts } from "./lib/portProbe.js";
import { startMultithreadController } from "./_multithread.js";
import { TerminalServer as Terminal } from "./classes/terminalServer.class.js";

let win: BrowserWindow | null = null;
let tty: InstanceType<typeof Terminal> | undefined;
let extraTtys: Record<number, InstanceType<typeof Terminal> | null> | undefined;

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
        if (extraTtys) {
            const extras = extraTtys;
            Object.keys(extras).forEach((key) => {
                const entry = extras[Number(key)];
                // Placeholder slots ({}) have no close() to call.
                if (entry && typeof entry.close === "function") {
                    entry.close();
                }
            });
        }
    } finally {
        process.exit(1);
    }
});

// Packaged --version/--help must not boot the whole app (window,
// terminal, single-instance lock): print and exit. Electron only
// handles these itself in dev runs.
if (process.argv.includes("--version") || process.argv.includes("-v")) {
    console.log(`eDEX-UI Community v${app.getVersion()} (Electron ${process.versions.electron})`);
    process.exit(0);
}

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

// Actual main-terminal port after the availability probe/fallback;
// null until initApp chooses it, before createWindow,
// so the renderer's getAppInfo always carries the real port.
let actualTerminalPort: number | null = null;
// file-icons.json is 3.1MB: load lazily on first use, not at boot.
// The matcher is script-generated ESM (tools/file-icons-
// generator.js) with a synchronous contract, so both load through
// createRequire on first use instead of a static import.
let matchIcon: ((name: string) => unknown) | null = null;
let fileIcons: Record<string, unknown> | null = null;
function loadFileIcons(): Record<string, unknown> {
    if (!fileIcons) {
        const require = createRequire(import.meta.url);
        // ESM default export; require() of an ES module returns
        // the namespace, so unwrap .default.
        const matcher: unknown = require("./assets/misc/file-icons-match.js");
        matchIcon = (typeof matcher === "function" ? matcher : (matcher as { default: unknown }).default) as (
            name: string
        ) => unknown;
        fileIcons = require("./assets/icons/file-icons.json") as Record<string, unknown>;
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
function bootTiming(label: string, atMs?: number): void {
    // atMs: renderer events converted onto this clock by the
    // bridge (timeOrigin + performance.now); default is now.
    const ms = typeof atMs === "number" && Number.isFinite(atMs) ? atMs : process.uptime() * 1000;
    signale.info(`Boot timing: ${label} at +${Math.round(ms)}ms`);
}
bootTiming("main script loaded");

// Path constants up front: handlers below reference them, and
// reading order should not require hunting hundreds of lines down.
const settingsFile = path.join(app.getPath("userData"), "settings.json");
const shortcutsFile = path.join(app.getPath("userData"), "shortcuts.json");
const lastWindowStateFile = path.join(app.getPath("userData"), "lastWindowState.json");
const versionsLogFile = path.join(app.getPath("userData"), "versions_log.json");
const themesDir = path.join(app.getPath("userData"), "themes");
const innerThemesDir = path.join(import.meta.dirname, "assets/themes");
const kblayoutsDir = path.join(app.getPath("userData"), "keyboards");
const innerKblayoutsDir = path.join(import.meta.dirname, "assets/kb_layouts");
const fontsDir = path.join(app.getPath("userData"), "fonts");
const innerFontsDir = path.join(import.meta.dirname, "assets/fonts");

// Asset mirror (themes/keyboards/fonts into userData) runs async
// after window creation: it used to hash/copy
// synchronously before app.whenReady, blocking first paint ~98ms
// on a fresh install. The theme/keyboard bridge handlers await
// this promise, so a fresh install still gets its theme, layout
// and fonts (fonts load from fontsDir after getTheme resolves).
// Settings/shortcuts/window-state creation stays synchronous and
// pre-window: loadSettings and the FS protected-file capture need
// those files to exist before initApp runs.
let resolveMirrorReady: (value?: void) => void = () => {};
const mirrorReady = new Promise<void>((resolve) => {
    resolveMirrorReady = resolve;
});
function startAssetMirror(): void {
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
// in src/bridge/<namespace>.ts and register against the shared ctx
// below; keep them thin and validating: every argument crossing IPC
// is untrusted renderer input. Spawn/override handlers register from
// initApp once terminal/settings state exists.

function readJsonFile(filePath: string): unknown {
    return JSON.parse(fs.readFileSync(filePath, { encoding: "utf-8" }));
}

function readSettingsSync(): BridgeSettings {
    return loadSettings();
}

// Bridge rule: validation failures are rejected with a plain
// error and logged via signale.warn — never silently coerced.
function reject(message: string): never {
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

function confirmInMain(title: string, detail: string): Promise<boolean> {
    return confirmQueue.confirm(title, detail);
}

function requireAbsolutePath(value: unknown, label: string): string {
    if (typeof value !== "string" || !path.isAbsolute(value)) {
        reject(`${label} must be an absolute path`);
    }
    return value;
}

function requireName(value: unknown, label: string): string {
    if (typeof value !== "string" || !/^[A-Za-z0-9._-]+$/.test(value)) {
        reject(`${label} must match /^[A-Za-z0-9._-]+$/`);
    }
    return value;
}

// Semantic settings checks that need the filesystem:
// shell must resolve to an existing executable, cwd must be an
// existing directory. Pure shape/range checks live in the valibot
// schema (lib/settingsSchema.js).
async function validateSettingsSemantics(settings: unknown): Promise<void> {
    const record = settings as Record<string, unknown>;
    if (record.shell !== undefined) {
        const shellValue = record.shell;
        if (typeof shellValue !== "string" || shellValue.length === 0) {
            throw new Error("settings.shell must be a non-empty string");
        }
        const resolved = await which(shellValue).catch(() => null);
        if (!resolved) throw new Error(`settings.shell is not an existing executable: ${shellValue}`);
        const stat = await fs.promises.stat(resolved).catch(() => null);
        if (!stat || !stat.isFile()) throw new Error(`settings.shell is not a file: ${shellValue}`);
        if (process.platform !== "win32" && (stat.mode & 0o111) === 0) {
            throw new Error(`settings.shell is not executable: ${shellValue}`);
        }
    }
    if (record.cwd !== undefined) {
        const cwdValue = record.cwd;
        if (typeof cwdValue !== "string" || !path.isAbsolute(cwdValue)) {
            throw new Error("settings.cwd must be an absolute path");
        }
        const stat = await fs.promises.stat(cwdValue).catch(() => null);
        if (!stat || !stat.isDirectory()) {
            throw new Error(`settings.cwd is not an existing directory: ${cwdValue}`);
        }
    }
}

// Load settings.json without ever hanging startup: a
// missing/broken/non-object file falls back to defaults with a
// warning (the broken file is left untouched for the user to fix),
// unknown/invalid values fall back per-field, and env/shellArgs are
// normalized to the shapes the terminal spawn needs.
// Settings as loadSettings returns them: BridgeSettings plus the
// fields _boot itself reads. Everything else rides the index
// signature for getSettings.
interface LoadedSettings extends BridgeSettings {
    monitor?: number;
    allowWindowed?: boolean;
    forceFullscreen?: boolean;
    experimentalFeatures?: boolean;
    port?: number;
}

function loadSettings(): LoadedSettings {
    const defaults = defaultSettings();
    let parsed: unknown;
    try {
        parsed = readJsonFile(settingsFile);
    } catch (err) {
        signale.warn(
            `Could not read settings file (${err instanceof Error ? err.message : String(err)}); using default settings.`
        );
        return defaults as unknown as LoadedSettings;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        signale.warn("Settings file is not a JSON object; using default settings.");
        return defaults as unknown as LoadedSettings;
    }
    const settings = { ...defaults } as unknown as LoadedSettings;
    for (const [key, value] of Object.entries(parsed)) {
        // Per-key valibot parse (lib/settingsSchema.js): one bad
        // value falls back to its default, the rest still load.
        // Issue messages are the exact strings the hand-written
        // validateSettings threw, so the warning wording is
        // unchanged. env/shellArgs come out already normalized;
        // the normalize pass below then only shapes the defaults.
        if (!Object.hasOwn(settingSchemas, key)) {
            signale.warn(`Ignoring invalid setting ${key}: unknown settings key: ${key}`);
            continue;
        }
        const result = safeParseSetting(key as SettingKey, value);
        if (result.success) {
            settings[key] = result.output;
        } else {
            signale.warn(`Ignoring invalid setting ${key}: ${result.issues[0].message}`);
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

function getWin(): BrowserWindow {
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
// imported directly by each bridge module. win/matchIcon/
// actualTerminalPort are getters because they are assigned after
// the handlers register. BridgeContext (bridge/context.ts) is the
// contract: bridge modules destructure only what they use.
const ctx: BridgeContext = {
    ipc,
    handle,
    on,
    signale,
    app,
    screen,
    shell,
    clipboard,
    globalShortcut,
    srcDir: import.meta.dirname,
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
        // Set by loadFileIcons() before any caller reads it
        // (bridge/assets matchIcons loads first).
        return matchIcon as (name: string) => unknown;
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

// With the other handlers, not at the end of initApp: the
// renderer calls getThemeOverride/getKbOverride during boot,
// before initApp finishes binding the terminal.
registerSettingsOverrides(ctx);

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
    writeFileAtomicSync(shortcutsFile, JSON.stringify(DEFAULT_SHORTCUTS, null, 4));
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
function recordVersionHistory(): void {
    const versionHistoryPath = versionsLogFile;
    fs.promises
        .readFile(versionHistoryPath, "utf-8")
        .then((raw) => {
            const parsed: unknown = JSON.parse(raw);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed)
                ? (parsed as Record<string, { firstSeen: number; lastSeen: number }>)
                : {};
        })
        .catch(() => ({}) as Record<string, { firstSeen: number; lastSeen: number }>)
        .then((versionHistory) => {
            const version = app.getVersion();
            const entry = versionHistory[version];
            if (!entry || typeof entry !== "object") {
                versionHistory[version] = { firstSeen: Date.now(), lastSeen: Date.now() };
            } else {
                entry.lastSeen = Date.now();
            }
            return writeFileAtomic(versionHistoryPath, JSON.stringify(versionHistory, null, 2));
        })
        .catch(() => {});
}

function createWindow(settings: LoadedSettings): void {
    signale.info("Creating window...");

    let display;
    if (settings.monitor !== undefined && !isNaN(settings.monitor)) {
        display = screen.getAllDisplays()[settings.monitor] || screen.getPrimaryDisplay();
    } else {
        display = screen.getPrimaryDisplay();
    }
    // Do not derive the fullscreen size from reported
    // display geometry at all. bounds+1 (upstream) and workArea
    // both overflowed a Hyprland output — the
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
    const window = new BrowserWindow({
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
            preload: path.join(import.meta.dirname, "preload.cjs"),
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

    win = window;
    setAppWindow(window, signale);
    void window.loadURL(pathToFileURL(path.join(import.meta.dirname, "ui.html")).href);

    signale.complete("Frontend window created!");
    bootTiming("window created");
    window.webContents.once("did-finish-load", () => bootTiming("frontend loaded (did-finish-load)"));
    window.show();
    let lastUseFullscreen = true;
    try {
        lastUseFullscreen = (readJsonFile(lastWindowStateFile) as { useFullscreen?: unknown }).useFullscreen !== false;
    } catch {
        // Broken window-state file: default to fullscreen.
    }
    if (settings.allowWindowed && !lastUseFullscreen) {
        window.setFullScreen(false);
    }

    // Give the compositor a moment to configure the
    // fullscreen window before locking resizability — setResizable(false)
    // pins min/max size hints, which can freeze a not-yet-configured
    // window at the wrong size. Then log the actual geometry (hard
    // evidence for real-machine runs) and apply the no-WM fallback:
    // without a window manager, no-geometry fullscreen stays at
    // Electron's 800x600 default, so size from the work area then.
    const settleWindowGeometry = async (): Promise<void> => {
        if (window.isDestroyed()) return;
        if (needsGeometryFallback(settings, display, window.getBounds())) {
            signale.warn(
                `Fullscreen window stuck at ${JSON.stringify(window.getBounds())} (no WM?); ` +
                    `sizing from workArea ${JSON.stringify(display.workArea)}`
            );
            window.setBounds(display.workArea);
        }
        if (!settings.allowWindowed) window.setResizable(false);
        let inner = "unavailable";
        try {
            inner = JSON.stringify(
                await window.webContents.executeJavaScript("[innerWidth, innerHeight, devicePixelRatio]")
            );
        } catch {
            // Renderer not ready yet; the bounds line still counts.
        }
        signale.info(
            `Window bounds ${JSON.stringify(window.getBounds())} contentBounds ${JSON.stringify(window.getContentBounds())} ` +
                `fullscreen ${window.isFullScreen()} inner [width,height,devicePixelRatio] ${inner}`
        );
    };
    if (settings.forceFullscreen && !settings.allowWindowed) {
        setTimeout(() => void settleWindowGeometry(), 1200);
    } else {
        if (!settings.allowWindowed) window.setResizable(false);
        window.webContents.once("did-finish-load", () => void settleWindowGeometry());
    }

    // Forward window events the renderer listens to via window.edex
    // (preload subscriptions): the 16:9 resize loop and the
    // leave-full-screen handler. Registered here, next to the window.
    window.on("resize", () => {
        if (!window.webContents.isDestroyed()) window.webContents.send("edex:window:resize", window.getSize());
    });
    window.on("leave-full-screen", () => {
        if (!window.webContents.isDestroyed()) window.webContents.send("edex:window:leave-full-screen");
    });

    signale.watch("Waiting for frontend connection...");
}

async function initApp(): Promise<void> {
    // The UI needs no web permissions (media/geolocation/etc.):
    // deny everything instead of inheriting Electron defaults.
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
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
    const cleanEnvPromise: Promise<Record<string, string | undefined>> = import("shell-env")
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

    // Multithreaded systeminformation controller: started after
    // window creation (its systeminformation tree is ~720KB of
    // lib code, required lazily inside the controller) but
    // synchronously, before the page can subscribe. Workers fork
    // lazily on first use.
    signale.pending("Starting multithreaded calls controller...");
    startMultithreadController();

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
    const bound = await attemptPorts(candidatePorts, async (port) => {
        signale.pending(`Creating new terminal process on port ${port}`);
        const candidate = new Terminal({
            role: "server",
            shell: settings.shell,
            params: settings.shellArgs,
            cwd: settings.cwd,
            env: cleanEnv,
            port,
            onCwdChange: (cwd: string) => fsCaps.grantRoot(cwd),
        });
        // A superseded candidate (bind conflict, being torn down
        // for the retry) must not quit the app when its shell dies.
        let superseded = false;
        candidate.onclosed = (code: number, signal?: number) => {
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
    });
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
    terminalRegistry.set(tty.port, tty as unknown as TerminalLike);
    signale.success(`Terminal back-end initialized!`);
    tty.onopened = () => {
        signale.success("Connected to frontend!");
        bootTiming("terminal connected");
        bootTiming("terminal usable");
        signale.timeEnd("Startup");
    };
    tty.onresized = (cols: unknown, rows: unknown) => {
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
        Terminal: Terminal as unknown as TerminalSpawnDeps["Terminal"],
        settings,
        cleanEnv,
        extraTtys: extraTtys as TerminalSpawnDeps["extraTtys"],
        getMainTty: () => tty as unknown as TerminalLike,
    });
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

app.on("web-contents-created", (_e, contents) => {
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
    if (extraTtys) {
        const extras = extraTtys;
        Object.keys(extras).forEach((key) => {
            const entry = extras[Number(key)];
            if (entry && typeof entry.close === "function") {
                entry.close();
            }
        });
    }
    signale.complete("Shutting down...");
});
