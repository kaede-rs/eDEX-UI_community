// Renderer entry (ESM): boot sequence, theme loading, lazy panel
// classes, terminal tabs and app shortcuts. Converted from the
// classic _renderer.js; every window publication below is kept
// verbatim (same names, same assignment order) because the panel
// classes, settings editor and boot log still resolve them as
// globals until they import this module. Script/load order, boot
// and initUI delay tables, DOM generation order and CSS cascade
// are unchanged; the only new publications are the top-level
// function declarations a classic script used to put on window
// implicitly (boot, initUI, reportBootFailure, ...), which
// renderer/bootLog.ts still calls as bare globals.
//
// All imports here are type-only (erased at build): the panel
// classes must NOT become static value imports, or their parse
// cost would move back in front of first paint and
// loadPanelClasses() would stop being lazy. Constructors are
// resolved as bare globals published by their own modules /
// classic scripts, exactly as before, and typed via the
// `declare const` block below.
import type { Settings, WindowState } from "./lib/settingsSchema.js";
import type { ShortcutEntry } from "./lib/shortcutsSchema.js";
import type { AudioManager as AudioManagerInstance } from "./classes/audiofx.class.js";
import type { Clock as ClockInstance } from "./classes/clock.class.js";
import type { Conninfo as ConninfoInstance } from "./classes/conninfo.class.js";
import type { Cpuinfo as CpuinfoInstance } from "./classes/cpuinfo.class.js";
import type { FuzzyFinder as FuzzyFinderInstance } from "./classes/fuzzyFinder.class.js";
import type { HardwareInspector as HardwareInspectorInstance } from "./classes/hardwareInspector.class.js";
import type { LocationGlobe as LocationGlobeInstance } from "./classes/locationGlobe.class.js";
import type { Modal as ModalInstance } from "./classes/modal.class.js";
import type { Netstat as NetstatInstance } from "./classes/netstat.class.js";
import type { RAMwatcher as RAMwatcherInstance } from "./classes/ramwatcher.class.js";
import type { Sysinfo as SysinfoInstance } from "./classes/sysinfo.class.js";
import type { Toplist as ToplistInstance } from "./classes/toplist.class.js";
import type { UpdateChecker as UpdateCheckerInstance } from "./classes/updateChecker.class.js";
import type { TerminalClient as TerminalClientInstance } from "./classes/terminalClient.class.js";
import type { Keyboard as KeyboardInstance } from "./classes/keyboard.class.js";
import type { FilesystemDisplay as FilesystemDisplayInstance } from "./classes/filesystem.class.js";

// Settings as the renderer sees them: the valibot Settings shape
// with the keys main's defaults (lib/bootDefaults) plus boot()'s
// argv overrides guarantee present. Everything else stays optional
// exactly as in the schema.
export type RendererSettings = Settings &
    Required<
        Pick<
            Settings,
            | "shell"
            | "termFontSize"
            | "theme"
            | "keyboard"
            | "port"
            | "nointro"
            | "nocursor"
            | "hideDotfiles"
            | "fsListView"
            | "allowWindowed"
            | "keepGeometry"
            | "nointroOverride"
            | "nocursorOverride"
        >
    >;

// Shortcut entries as forwarded to the renderer: the valibot
// ShortcutEntry plus the two pass-through flags registerAll and
// the help modal read (looseObject keeps them unvalidated).
export type RendererShortcut = ShortcutEntry & { enabled?: boolean; linebreak?: boolean };

// Theme file shape. Sections/values are user-installed JSON, so
// _loadTheme treats every interpolated value as untrusted and
// validates it (_safeCssColor/_safeFontName/_safeRgbComponent/
// _purifyCSS); the index signatures keep extra theme keys legal.
// r/g/b are stamped by _loadTheme from the validated components.
export interface Theme {
    colors: { [key: string]: unknown };
    cssvars: { [key: string]: unknown };
    terminal: { fontSize?: number; [key: string]: unknown };
    globe: { [key: string]: unknown };
    injectCSS?: unknown;
    r: number;
    g: number;
    b: number;
    [key: string]: unknown;
}
// What getTheme hands _loadTheme: sections may be missing entirely
// (defaulted in _loadTheme) and r/g/b are not stamped yet.
export interface ThemeInput {
    colors?: Record<string, unknown>;
    cssvars?: Record<string, unknown>;
    terminal?: Record<string, unknown>;
    globe?: Record<string, unknown>;
    injectCSS?: unknown;
    [key: string]: unknown;
}

export interface EdexPaths {
    userData: string;
    themesDir: string;
    keyboardsDir: string;
    fontsDir: string;
    [key: string]: string;
}

export interface EdexAppInfo {
    version: string;
    electronVersion: string;
    platform: string;
    isArch: boolean;
    terminalPort: number;
    argv: { nointro: boolean; nocursor: boolean };
    [key: string]: unknown;
}

// Interim shared-state home (see below); mirrored settings/theme/
// mods carry the same types as their window publications.
export interface EdexState {
    skipAnimation: boolean;
    settings?: RendererSettings;
    theme?: Theme;
    mods?: Mods;
    _skipIntro?: () => void;
}

// Panel instances created by initPanels(), in creation order.
export interface Mods {
    clock: ClockInstance;
    sysinfo: SysinfoInstance;
    hardwareInspector: HardwareInspectorInstance;
    cpuinfo: CpuinfoInstance;
    ramwatcher: RAMwatcherInstance;
    toplist: ToplistInstance;
    netstat: NetstatInstance;
    globe: LocationGlobeInstance;
    conninfo: ConninfoInstance;
}

export interface TerminalSpawnResult {
    ok: boolean;
    port?: number;
    error?: string;
}

// The preload bridge contract (window.edex, see preload.ts),
// declared here by the producer of the renderer globals until
// preload exports it. Methods this file does not call are typed
// from their renderer consumers; untyped payloads stay unknown.
export interface EdexBridge {
    app: {
        getAppInfo: () => Promise<EdexAppInfo>;
        getPaths: () => Promise<EdexPaths>;
        getAllDisplays: () => Promise<unknown[]>;
        getUptime: () => Promise<number>;
        focus: () => void;
        quit: () => void;
        relaunch: () => void;
        bootTiming: (label: string, rendererMs: number, timeOrigin: number) => void;
    };
    settings: {
        getSettings: () => Promise<RendererSettings>;
        saveSettings: (settings: unknown) => Promise<unknown>;
        getShortcuts: () => Promise<RendererShortcut[]>;
        getWindowState: () => Promise<WindowState>;
        getThemeOverride: () => Promise<string | null>;
        getKbOverride: () => Promise<string | null>;
        setThemeOverride: (name: string) => Promise<unknown>;
        setKbOverride: (name: string | undefined) => Promise<unknown>;
    };
    assets: {
        listThemes: () => Promise<string[]>;
        listKeyboards: () => Promise<string[]>;
        getTheme: (name: string) => Promise<ThemeInput>;
        getKeyboardLayout: (name: string) => Promise<Record<string, Array<Record<string, string>>>>;
        getBootLog: () => Promise<string[]>;
        getDisplayName: () => Promise<string | null>;
        readBundledAsset: (relPath: string) => Promise<unknown>;
        getIcons: (names: string[]) => Promise<Record<string, { width: number; height: number; svg: string }>>;
        getGridData: () => Promise<{ tiles: unknown }>;
        matchIcons: (names: string[]) => Promise<string[]>;
    };
    log: {
        log: (level: string, message: string) => Promise<unknown>;
    };
    sysinfo: {
        call: (prop: string, ...args: unknown[]) => Promise<unknown>;
        subscribe: () => void;
        setActive: (active: boolean) => void;
        setIface: (iface: unknown) => Promise<unknown>;
        onUpdate: (handler: (updates: Record<string, { value: unknown; intervalMs: number }>) => void) => () => void;
    };
    terminal: {
        spawn: () => Promise<TerminalSpawnResult>;
        getConnection: (port: number) => Promise<{ port: number; token: string }>;
        send: (port: number, ...args: unknown[]) => void;
        onMessage: (port: number, handler: (...args: string[]) => void) => () => void;
        computeColors: (colorFilter: unknown, themeColor: string) => Promise<Record<string, string>>;
    };
    window: {
        toggleFullscreen: () => Promise<boolean>;
        setFullscreen: (on: boolean) => Promise<unknown>;
        isFullscreen: () => Promise<boolean>;
        isMaximized: () => Promise<boolean>;
        unmaximize: () => Promise<unknown>;
        minimize: () => Promise<unknown>;
        setSize: (width: number, height: number) => Promise<unknown>;
        getSize: () => Promise<[number, number]>;
        toggleDevTools: () => Promise<unknown>;
        onResize: (handler: () => void) => () => void;
        onLeaveFullscreen: (handler: () => void) => () => void;
    };
    shortcuts: {
        registerAll: (shortcuts: RendererShortcut[]) => Promise<{ registered: string[]; failed: string[] }>;
        unregisterAll: () => Promise<unknown>;
        onTrigger: (handler: (shortcut: RendererShortcut) => void) => () => void;
    };
    clipboard: {
        readText: () => Promise<string>;
        writeText: (text: string) => Promise<unknown>;
    };
    shell: {
        openExternal: (url: string) => Promise<unknown>;
        openPath: (path: string) => Promise<unknown>;
    };
    update: {
        checkForUpdate: () => Promise<{ status: string; error?: string; tag?: string; url?: string }>;
    };
    geo: {
        lookup: (ip: string) => Promise<unknown>;
        ready: () => Promise<boolean>;
    };
    net: {
        getExternalIp: (localAddress: string) => Promise<string>;
        ping: (target: string, port: number, localAddress: string) => Promise<number>;
    };
    fs: {
        listDir: (dirPath: string) => Promise<
            Array<{
                name: string;
                path: string;
                lstatFailed?: boolean;
                mtimeMs?: number;
                isDirectory?: boolean;
                isSymbolicLink?: boolean;
                isFile?: boolean;
                size?: number;
                [key: string]: unknown;
            }>
        >;
        grantMount: (dirPath: string) => Promise<unknown>;
        watchDir: (dirPath: string) => Promise<unknown>;
        onFsChanged: (handler: (eventType: string) => void) => () => void;
        unwatch: () => Promise<unknown>;
        exists: (path: string) => Promise<boolean>;
        readFile: (path: string, encoding: string) => Promise<string>;
        readFileBytes: (path: string) => Promise<unknown>;
        writeFile: (path: string, content: unknown) => Promise<unknown>;
        getParentDir: (path: string) => Promise<string>;
        resolvePath: (base: string, ...parts: string[]) => Promise<string>;
        lookupMime: (ext: string) => Promise<string | false>;
        getMimeCharset: (type: string) => Promise<string | false>;
    };
}

// Named sounds on AudioManager (its index signature alone cannot
// express that these always exist as playable stubs).
export type AudioManagerSounds = Record<
    | "stdout"
    | "stdin"
    | "folder"
    | "granted"
    | "keyboard"
    | "theme"
    | "expand"
    | "panels"
    | "scan"
    | "denied"
    | "info"
    | "alarm"
    | "error",
    { play: () => void }
>;

type SafeCssColor = {
    (value: unknown, fallback: string): string;
    (value: unknown, fallback: undefined): string | undefined;
    (value: unknown, fallback: string | undefined): string | undefined;
};

// Window publications owned by this file (producer side). The
// overlapping `any` entries in src/types/globals.d.ts (edex,
// settings, theme, term, mods, keyboard, audioManager, fsDisp,
// shortcuts, lastWindowState, termColors, activeFuzzyFinder,
// openSettings, toggleFullScreen, edexPaths, edexAppInfo,
// edexState, _escapeHtml, _delay, currentTerm) are superseded by
// these declarations and are for the integration pass to delete
// there; this file does not depend on globals.d.ts.
declare global {
    interface Window {
        edex: EdexBridge;
        edexState: EdexState;
        eval: (code?: string) => never;
        _escapeHtml: (text: unknown) => string;
        _encodePathURI: (path: string) => string;
        _purifyCSS: (str: unknown) => string;
        _safeCssColor: SafeCssColor;
        _safeFontName: (value: unknown, fallback: string) => string;
        _safeRgbComponent: (value: unknown, fallback: number) => number;
        _delay: (ms: number) => Promise<void>;
        edexAppInfo: EdexAppInfo;
        edexPaths: EdexPaths;
        settings: RendererSettings;
        shortcuts: RendererShortcut[];
        lastWindowState: WindowState;
        audioManager: AudioManagerInstance & AudioManagerSounds;
        _loadTheme: (theme: ThemeInput) => Promise<void>;
        theme: Theme;
        termColors: Record<string, string> | undefined;
        edexErrorsModals: ModalInstance[];
        openSettings: () => Promise<void>;
        term: Record<number, TerminalClientInstance | null | undefined>;
        currentTerm: number;
        keyboard: KeyboardInstance;
        mods: Mods;
        fsDisp: FilesystemDisplayInstance;
        updateCheck: UpdateCheckerInstance;
        themeChanger: (name: string) => void;
        remakeKeyboard: (name: string) => void;
        focusShellTab: (tabIndex: number) => Promise<void>;
        toggleFullScreen: () => Promise<void>;
        openShortcutsHelp: () => void;
        useAppShortcut: (action: string) => void;
        activeFuzzyFinder: FuzzyFinderInstance;
        registerKeyboardShortcuts: () => Promise<string[]>;
        resizeTimeout: ReturnType<typeof setTimeout> | null;
        // Top-level functions a classic script published implicitly;
        // bootLog still calls four of these as bare globals.
        installIntroSkip: typeof installIntroSkip;
        removeIntroSkip: typeof removeIntroSkip;
        boot: typeof boot;
        reportBootFailure: typeof reportBootFailure;
        initGraphicalErrorHandling: typeof initGraphicalErrorHandling;
        waitForFonts: typeof waitForFonts;
        loadPanelClasses: typeof loadPanelClasses;
        prepareEarlyTerminal: typeof prepareEarlyTerminal;
        createMainTerminal: typeof createMainTerminal;
        buildShell: typeof buildShell;
        initKeyboard: typeof initKeyboard;
        initPanels: typeof initPanels;
        revealTerminal: typeof revealTerminal;
        initUI: typeof initUI;
    }
}

// Bare globals produced by other files, resolved through window at
// call time exactly as in the classic-script layout, typed from
// their producer modules.
declare const Modal: typeof import("./classes/modal.class.js").Modal;
declare const AudioManager: typeof import("./classes/audiofx.class.js").AudioManager;
declare const Clock: typeof import("./classes/clock.class.js").Clock;
declare const Sysinfo: typeof import("./classes/sysinfo.class.js").Sysinfo;
declare const HardwareInspector: typeof import("./classes/hardwareInspector.class.js").HardwareInspector;
declare const Cpuinfo: typeof import("./classes/cpuinfo.class.js").Cpuinfo;
declare const RAMwatcher: typeof import("./classes/ramwatcher.class.js").RAMwatcher;
declare const Toplist: typeof import("./classes/toplist.class.js").Toplist;
declare const Netstat: typeof import("./classes/netstat.class.js").Netstat;
declare const LocationGlobe: typeof import("./classes/locationGlobe.class.js").LocationGlobe;
declare const Conninfo: typeof import("./classes/conninfo.class.js").Conninfo;
declare const FuzzyFinder: typeof import("./classes/fuzzyFinder.class.js").FuzzyFinder;
declare const UpdateChecker: typeof import("./classes/updateChecker.class.js").UpdateChecker;
declare const TerminalClient: typeof import("./classes/terminalClient.class.js").TerminalClient;
declare const Keyboard: typeof import("./classes/keyboard.class.js").Keyboard;
declare const FilesystemDisplay: typeof import("./classes/filesystem.class.js").FilesystemDisplay;
declare const displayLine: typeof import("./renderer/bootLog.js").displayLine;
declare const getDisplayName: typeof import("./renderer/bootLog.js").getDisplayName;
declare const initSystemInformationProxy: typeof import("./renderer/siProxy.js").initSystemInformationProxy;
declare const loadScriptOnce: typeof import("./lib/pollWhileVisible.js").loadScriptOnce;
declare const loadCssOnce: typeof import("./lib/pollWhileVisible.js").loadCssOnce;
// Published on window at the top of this file; bare call sites
// below resolve through that publication, as before.
declare const _delay: (ms: number) => Promise<void>;
// window.settings, read bare in a few handlers; resolving through
// the global object keeps the settings editor's wholesale
// replacement of window.settings visible here.
declare const settings: RendererSettings;

// Single interim home for shared renderer state (ESM conversion
// deletes this). settings/theme/mods are mirrored here as they
// are assigned; skipAnimation is the intro-skip flag.
// eslint-disable-next-line no-restricted-syntax -- the edexState home itself
window.edexState = window.edexState || { skipAnimation: false };

// Disable eval()
// (Upstream also assigned global.eval, but the sandboxed renderer has
// no Node `global` — that assignment threw ReferenceError at load and
// killed this whole file before boot() ran. window.eval is the only
// eval in this context.)
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.eval = function () {
    throw new Error("eval() is disabled for security reasons.");
};
// Security helper :)
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._escapeHtml = (text: unknown): string => {
    const map: Record<string, string> = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
    };
    return String(text).replace(/[&<>"']/g, (m) => {
        return map[m] as string;
    });
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._encodePathURI = (uri: unknown): string => {
    // Encode per path segment so quotes, #, ? and spaces in a file
    // name cannot break out of the src attribute or change the URL.
    return String(uri)
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._purifyCSS = (str: unknown): string => {
    if (typeof str === "undefined") return "";
    if (typeof str !== "string") {
        str = (str as { toString: () => string }).toString();
    }
    // Theme CSS is a user-installed customization feature, but it must
    // not break out of the <style> element or pull remote resources.
    // Repeat until stable: one pass can re-form a removed token from
    // the halves around it ("<st<styleyle" -> "<style").
    // No "<" survives at all: CSS has no "<" token outside strings,
    // and without it no </style> breakout can be re-formed.
    let purified = (str as string).replace(/</g, "");
    let previous: string;
    do {
        previous = purified;
        purified = purified
            .replace(/@import[^;]+;/gi, "")
            .replace(/url\s*\([^)]*\)/gi, "")
            .replace(/expression\s*\([^)]*\)/gi, "")
            .replace(/javascript\s*:/gi, "");
    } while (purified !== previous);
    return purified;
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._safeCssColor = ((value: unknown, fallback: string | undefined): string | undefined => {
    if (typeof value !== "string") return fallback;
    const trimmed = value.trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
    if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/.test(trimmed)) {
        return trimmed;
    }
    if (/^[a-zA-Z]{1,32}$/.test(trimmed)) return trimmed;
    return fallback;
}) as SafeCssColor;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._safeFontName = (value: unknown, fallback: string): string => {
    return typeof value === "string" && /^[A-Za-z0-9 _-]{1,64}$/.test(value) ? value : fallback;
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._safeRgbComponent = (value: unknown, fallback: number): number => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= 255 ? n : fallback;
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._delay = (ms: number): Promise<void> => {
    // Animation skip: any key/click during intro/initUI sets
    // edexState.skipAnimation; remaining animation delays then
    // resolve immediately and the same final UI is reached.
    if (window.edexState && window.edexState.skipAnimation) return Promise.resolve();
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
};

// Boot timing honesty: report the real first contentful
// paint; main's did-finish-load stamp is "frontend loaded", which is
// neither first paint nor terminal-visible. Main stamps arrival on
// its process.uptime origin; performance.now() rides along.
try {
    new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
            if (entry.name === "first-contentful-paint") {
                window.edex.app.bootTiming("first-contentful-paint", entry.startTime, performance.timeOrigin);
            }
        }
    }).observe({ type: "paint", buffered: true });
} catch {
    // Paint timing is diagnostics only; never block boot on it.
}

// Initiate basic error handling
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.onerror = (msg: string | Event, path?: string, line?: number, col?: number, error?: Error) => {
    const bootScreen = document.getElementById("boot_screen");
    if (!bootScreen) return;
    bootScreen.append(document.createTextNode(`${error} :  ${msg}`), document.createElement("br"));
    bootScreen.append(document.createTextNode(`==> at ${path}  ${line}:${col}`));
};

// Bridge bootstrap: config, paths and app info come from main
// via window.edex (preload); nothing in this file requires Node anymore.
// window.settings / window.shortcuts / window.lastWindowState are plain
// in-memory copies, loaded here and persisted via the bridge.
// Assigned in boot() before any use; the null initial value is
// the classic script's, kept so pre-boot reads fail identically.
let edexPaths = null as unknown as EdexPaths;
let edexAppInfo = null as unknown as EdexAppInfo;

// Any key/click while the intro/initUI animation runs skips the
// remaining animation (delays resolve immediately, boot log jumps
// to the title screen) and lands on the identical final UI.
// Removed once the terminal is revealed + focused, so normal
// typing/clicking afterwards is untouched.
export function installIntroSkip(): void {
    const skip = () => {
        window.edexState.skipAnimation = true;
        // CSS transitions (shell expand etc.) would otherwise
        // keep animating for seconds after the delays are
        // skipped, leaving fit() measuring a near-zero box.
        document.body.classList.add("skip-animation");
    };
    window.edexState._skipIntro = skip;
    window.addEventListener("keydown", skip, true);
    window.addEventListener("mousedown", skip, true);
}
export function removeIntroSkip(): void {
    if (!window.edexState._skipIntro) return;
    window.removeEventListener("keydown", window.edexState._skipIntro, true);
    window.removeEventListener("mousedown", window.edexState._skipIntro, true);
    delete window.edexState._skipIntro;
}

export async function boot(): Promise<void> {
    // Batch the independent boot IPC calls.
    const [appInfo, paths, settings, shortcuts, lastWindowState, themeOverride, kbOverride] = await Promise.all([
        window.edex.app.getAppInfo(),
        window.edex.app.getPaths(),
        window.edex.settings.getSettings(),
        window.edex.settings.getShortcuts(),
        window.edex.settings.getWindowState(),
        window.edex.settings.getThemeOverride(),
        window.edex.settings.getKbOverride(),
    ]);
    edexAppInfo = appInfo;
    edexPaths = paths;
    // _loadTheme and the classes read these as window properties
    // (window.edexPaths.fontsDir, window.edexAppInfo.platform, ...);
    // the module-level lets alone do not create window properties
    // (top-level `let` never does), so publish them here.
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.edexAppInfo = edexAppInfo;
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.edexPaths = edexPaths;

    // Load config
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.settings = settings;
    window.edexState.settings = settings;
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.shortcuts = shortcuts;
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.lastWindowState = lastWindowState;

    // Load CLI parameters
    window.settings.nointroOverride = edexAppInfo.argv.nointro;
    window.settings.nocursorOverride = edexAppInfo.argv.nocursor;

    // Retrieve theme override (hotswitch)
    if (themeOverride !== null) {
        window.settings.theme = themeOverride;
        window.settings.nointroOverride = true;
    }
    try {
        await window._loadTheme(await window.edex.assets.getTheme(window.settings.theme));
    } catch (err) {
        // Missing/corrupt theme file must not hang on the boot
        // screen: fall back to the bundled default.
        console.warn(`Theme "${window.settings.theme}" failed to load (${(err as Error).message}); using "tron".`);
        window.settings.theme = "tron";
        await window._loadTheme(await window.edex.assets.getTheme("tron"));
    }

    // Same for keyboard override/hotswitch
    if (kbOverride !== null) {
        window.settings.keyboard = kbOverride;
        window.settings.nointroOverride = true;
    }

    // Register global shortcuts (main owns registration now).
    window.registerKeyboardShortcuts();

    // Init audio
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.audioManager = new AudioManager() as AudioManagerInstance & AudioManagerSounds;

    // See #223
    window.edex.app.focus();

    // Pre-create the (invisible) main shell + terminal now so the
    // socket connects during the boot log / title animation
    // instead of after it. initUI reuses this shell.
    prepareEarlyTerminal();
    installIntroSkip();

    // Panel classes parse in parallel with the intro/fonts;
    // initUI awaits them before first use.
    loadPanelClasses();

    if (window.settings.nointro || window.settings.nointroOverride) {
        initGraphicalErrorHandling();
        initSystemInformationProxy();
        (document.getElementById("boot_screen") as HTMLElement).remove();
        document.body.setAttribute("class", "");
        waitForFonts()
            .then(() => initUI())
            .catch(reportBootFailure);
    } else {
        displayLine().catch(reportBootFailure);
    }
}

// Renderer startup failures must be visible, not a silent hang on
// the boot screen. window.onerror does not catch
// promise rejections, so boot()/initUI() get explicit catches.
export function reportBootFailure(err: unknown): void {
    console.error(err);
    let bootScreen = document.getElementById("boot_screen");
    if (!bootScreen) {
        bootScreen = document.createElement("section");
        bootScreen.id = "boot_screen";
        document.body.appendChild(bootScreen);
    }
    bootScreen.append(
        document.createTextNode(
            `eDEX-UI failed to start: ${err && (err as Error).message ? (err as Error).message : err}`
        ),
        document.createElement("br"),
        document.createTextNode("Check settings.json / theme / keyboard layout files, then reload.")
    );
}
boot().catch(reportBootFailure);

// Load UI theme
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._loadTheme = async (theme: ThemeInput): Promise<void> => {
    const existingTheming = document.querySelector("style.theming");
    if (existingTheming) {
        existingTheming.remove();
    }

    // Theme files live in userData and are user-installed, but every
    // value interpolated into CSS/DOM is schema-validated anyway
    // Rgb components are integers 0-255, font names and
    // colors match strict patterns, and injectCSS cannot break out
    // of the style element or load remote resources (_purifyCSS).
    const colors: Record<string, unknown> = theme.colors || {};
    const cssvars: Record<string, unknown> = theme.cssvars || {};
    const terminal: Record<string, unknown> = theme.terminal || {};
    const globe: Record<string, unknown> = theme.globe || {};
    theme.colors = colors;
    theme.cssvars = cssvars;
    theme.terminal = terminal;
    theme.globe = globe;
    const r = window._safeRgbComponent(colors.r, 170);
    const g = window._safeRgbComponent(colors.g, 207);
    const b = window._safeRgbComponent(colors.b, 209);
    const fontMain = window._safeFontName(cssvars.font_main, "IBM Plex Sans Condensed");
    const fontMainLight = window._safeFontName(cssvars.font_main_light, "IBM Plex Sans Condensed Light");
    const fontMono = window._safeFontName(terminal.fontFamily, "Fira Mono");
    // Overwrite every theme color with its validated form:
    // classes interpolate theme.colors.light_black into SVG
    // fill attributes via innerHTML, so the raw theme value must
    // never survive load. Trust boundary: themes are user-installed
    // customization (injectCSS is purified, colors/fonts validated
    // here) — only install themes you trust, see README.
    const colorFallbacks: Record<string, string | undefined> = {
        black: "#000000",
        light_black: "#05080d",
        grey: "#262828",
        red: "red",
        yellow: "yellow",
    };
    for (const key of Object.keys(colors)) {
        if (typeof colors[key] === "string") {
            colors[key] = window._safeCssColor(colors[key], colorFallbacks[key]);
        }
    }
    for (const key of Object.keys(globe)) {
        if (typeof globe[key] === "string") {
            globe[key] = window._safeCssColor(globe[key], undefined);
        }
    }
    cssvars.font_main = fontMain;
    cssvars.font_main_light = fontMainLight;
    terminal.fontFamily = fontMono;

    // Load fonts (file:// URLs from the fonts dir; backslashes become
    // forward slashes exactly as the old path.join(...).replace() did).
    const fontUrl = (name: string): string =>
        `${window.edexPaths.fontsDir}/${name.toLowerCase().replace(/ /g, "_")}.woff2`.replace(/\\/g, "/");
    const mainFont = new FontFace(fontMain, `url("${fontUrl(fontMain)}")`);
    const lightFont = new FontFace(fontMainLight, `url("${fontUrl(fontMainLight)}")`);
    const termFont = new FontFace(fontMono, `url("${fontUrl(fontMono)}")`);

    document.fonts.add(mainFont);
    document.fonts.load("12px " + fontMain);
    document.fonts.add(lightFont);
    document.fonts.load("12px " + fontMainLight);
    document.fonts.add(termFont);
    document.fonts.load("12px " + fontMono);

    const style = document.createElement("style");
    style.className = "theming";
    style.textContent = `
    :root {
        --font_main: "${fontMain}";
        --font_main_light: "${fontMainLight}";
        --font_mono: "${fontMono}";
        --color_r: ${r};
        --color_g: ${g};
        --color_b: ${b};
        --color_black: ${window._safeCssColor(colors.black, "#000000")};
        --color_light_black: ${window._safeCssColor(colors.light_black, "#05080d")};
        --color_grey: ${window._safeCssColor(colors.grey, "#262828")};

        /* Used for error and warning modals */
        --color_red: ${window._safeCssColor(colors.red, "red")};
        --color_yellow: ${window._safeCssColor(colors.yellow, "yellow")};
    }

    body {
        font-family: var(--font_main), sans-serif;
        cursor: ${window.settings.nocursorOverride || window.settings.nocursor ? "none" : "default"} !important;
    }

    * {
           ${window.settings.nocursorOverride || window.settings.nocursor ? "cursor: none !important;" : ""}
    }

    ${window._purifyCSS(theme.injectCSS || "")}
    `;
    document.head.appendChild(style);

    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.theme = theme as Theme;
    window.edexState.theme = theme as Theme;
    window.theme.r = r;
    window.theme.g = g;
    window.theme.b = b;

    // Terminal xterm palette, computed in main (`color` is ESM-only):
    // cached here so the terminal client can read it synchronously at
    // construction. On failure (e.g. a theme with non-numeric r/g/b),
    // leave it undefined and the terminal falls back to the unfiltered
    // base colors.
    try {
        // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
        window.termColors = await window.edex.terminal.computeColors(terminal.colorFilter, `rgb(${r}, ${g}, ${b})`);
    } catch {
        // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
        window.termColors = undefined;
    }
};

export function initGraphicalErrorHandling(): void {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.edexErrorsModals = [];
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.onerror = (msg: string | Event, path?: string, line?: number, col?: number, error?: Error) => {
        const errorModal = new Modal({
            type: "error",
            title: String(error),
            message: `${msg}\n        at ${path}  ${line}:${col}`,
        });
        window.edexErrorsModals.push(errorModal);

        window.edex.log.log("error", `${error}: ${msg}`);
        window.edex.log.log("debug", `at ${path} ${line}:${col}`);
    };
}

// document.fonts.ready resolves once all pending font loads finish,
// and immediately if none are pending — so it covers every state this
// is called in. The old code only attached its onloadingdone handler
// inside a readystatechange listener: when boot() reached this point
// after readyState was already "complete" but the theme fonts (started
// in _loadTheme) were still loading, that listener never fired again
// and initUI never ran. The app sat on a black screen with "Waiting
// for frontend connection..." and zero console output
// (appInfo/paths/settings/audio all set, boot_screen removed,
// main_shell never created).
// Upstream bug, not a regression; the fix is a one-liner
// because FontFaceSet.ready already is the promise this wanted.
export function waitForFonts(): Promise<FontFaceSet> {
    return document.fonts.ready;
}

// Panel/keyboard/filesystem classes + settings editor load lazily
// ~186KB of classic scripts used to block first paint
// in ui.html, but nothing needs them until initUI (keyboard, then
// panels). boot() starts the parallel load so it overlaps the
// intro/boot log/fonts; initUI awaits it before Keyboard.create.
// No parse-time cross-dependencies between the files (each only
// declares its class), so completion order does not matter.
// Path constants refer to BUILD OUTPUT names (layout-preserving
// per-file emit: classes/clock.class.ts -> classes/clock.class.js),
// not .ts sources. If the integration pass changes the emit
// layout or extensions, these three lists are the only place in
// this file to adjust; load order/parallelism below must not
// change (all scripts + CSS start together, initUI awaits).
export const PANEL_CLASS_SCRIPTS = [
    "classes/clock.class.js",
    "classes/sysinfo.class.js",
    "classes/hardwareInspector.class.js",
    "classes/cpuinfo.class.js",
    "classes/netstat.class.js",
    "classes/conninfo.class.js",
    "classes/locationGlobe.class.js",
    "classes/ramwatcher.class.js",
    "classes/toplist.class.js",
    "classes/keyboard.class.js",
    "classes/filesystem.class.js",
    "classes/fuzzyFinder.class.js",
    "classes/docReader.class.js",
    "classes/mediaPlayer.class.js",
    "classes/updateChecker.class.js",
    "settingsEditor.js",
] as const;
export const PANEL_CSS = [
    "assets/css/media_player.css",
    "assets/css/filesystem.css",
    "assets/css/keyboard.css",
    "assets/css/mod_column.css",
    "assets/css/mod_clock.css",
    "assets/css/mod_sysinfo.css",
    "assets/css/mod_hardwareInspector.css",
    "assets/css/mod_cpuinfo.css",
    "assets/css/mod_netstat.css",
    "assets/css/mod_conninfo.css",
    "assets/css/mod_globe.css",
    "assets/css/mod_ramwatcher.css",
    "assets/css/mod_toplist.css",
    "assets/css/mod_fuzzyFinder.css",
    "assets/css/mod_processlist.css",
] as const;
let panelClassesPromise: Promise<unknown[]> | null = null;
export function loadPanelClasses(): Promise<unknown[]> {
    if (!panelClassesPromise) {
        panelClassesPromise = Promise.all([
            ...PANEL_CLASS_SCRIPTS.map((src) => loadScriptOnce(src)),
            ...PANEL_CSS.map((href) => loadCssOnce(href)),
        ]);
        // boot() starts this long before initUI awaits it; keep an
        // early failure from surfacing as an unhandled rejection.
        // Awaiting the original promise still throws into initUI.
        panelClassesPromise.catch(() => {});
    }
    return panelClassesPromise;
}
// Settings shortcut can fire during the intro, before
// settingsEditor.js replaces this stub with the real editor. If
// the panel classes fail to load (or settingsEditor.js did not
// replace the stub), log and no-op instead of recursing into the
// stub forever.
const openSettingsStub = async () => {
    try {
        await loadPanelClasses();
    } catch (err) {
        console.warn(`Settings editor unavailable: panel classes failed to load (${(err as Error).message})`);
        return;
    }
    if (window.openSettings === openSettingsStub) {
        console.warn("Settings editor unavailable: settingsEditor.js did not load");
        return;
    }
    return window.openSettings();
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.openSettings = openSettingsStub;

// Build the tab strip + main terminal client. Called at the very
// start of initUI so connection overlaps the intro animation.
// xterm UMD bundles (~490KB) load in parallel with boot IPC /
// intro instead of blocking first paint in ui.html head.
// createMainTerminal waits for this via prepareEarlyTerminal.
export const XTERM_SCRIPTS = [
    "node_modules/@xterm/xterm/lib/xterm.js",
    "node_modules/@xterm/addon-attach/lib/addon-attach.js",
    "node_modules/@xterm/addon-fit/lib/addon-fit.js",
] as const;
const xtermReady = Promise.all(XTERM_SCRIPTS.map((src) => loadScriptOnce(src)));
xtermReady.catch(() => {}); // awaited in prepareEarlyTerminal
let mainTerminalReady: Promise<void> | null = null;
export function prepareEarlyTerminal(): Promise<void> | null {
    if (document.getElementById("main_shell")) return mainTerminalReady;
    document.body.insertAdjacentHTML(
        "beforeend",
        `<section id="main_shell" style="height:0%;width:0%;opacity:0;margin-bottom:30vh;" data-augmented-ui="bl-clip tr-clip border">
        <h3 class="title" style="opacity:0;"><p>TERMINAL</p><p>MAIN SHELL</p></h3>
        <h1 id="main_shell_greeting"></h1>
    </section>`
    );
    mainTerminalReady = xtermReady.then(() => createMainTerminal());
    return mainTerminalReady;
}

export function createMainTerminal(): void {
    if (window.term && window.term[0]) return;
    const shellContainer = document.getElementById("main_shell") as HTMLElement;
    shellContainer.insertAdjacentHTML(
        "beforeend",
        `
        <ul id="main_shell_tabs">
            <li id="shell_tab0" data-shell-tab="0" class="active"><p>MAIN SHELL</p></li>
            <li id="shell_tab1" data-shell-tab="1"><p>EMPTY</p></li>
            <li id="shell_tab2" data-shell-tab="2"><p>EMPTY</p></li>
            <li id="shell_tab3" data-shell-tab="3"><p>EMPTY</p></li>
            <li id="shell_tab4" data-shell-tab="4"><p>EMPTY</p></li>
        </ul>
        <div id="main_shell_innercontainer">
            <pre id="terminal0" class="active"></pre>
            <pre id="terminal1"></pre>
            <pre id="terminal2"></pre>
            <pre id="terminal3"></pre>
            <pre id="terminal4"></pre>
        </div>`
    );
    (document.getElementById("main_shell_tabs") as HTMLElement).addEventListener("click", (e) => {
        const tab = (e.target as HTMLElement).closest<HTMLElement>("[data-shell-tab]");
        if (tab) window.focusShellTab(Number(tab.dataset.shellTab));
    });
    const mainTerm = new TerminalClient({
        role: "client",
        parentId: "terminal0",
        port: edexAppInfo.terminalPort || window.settings.port || 3000,
        // Main may still be starting, or may move the terminal
        // to the next port on a bind conflict; the client
        // retries and re-reads the actual port (see
        // terminalClient.class.ts).
        retryConnect: true,
    });
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.term = {
        0: mainTerm,
    };
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.currentTerm = 0;
    mainTerm.onprocesschange = (p) => {
        const label = document.createElement("p");
        label.textContent = `MAIN - ${p}`;
        (document.getElementById("shell_tab0") as HTMLElement).replaceChildren(label);
    };
    mainTerm.term.writeln(
        "\x1b[1m" + `Welcome to eDEX-UI v${edexAppInfo.version} - Electron v${edexAppInfo.electronVersion}` + "\x1b[0m"
    );
}

// Create the UI's html structure and initialize the terminal client and the keyboard
// initUI split into shell construction, keyboard, panels and
// terminal reveal. Animation order/delays are unchanged for
// viewers who do not skip; keyboard creation now runs parallel
// with the shell-expand delays, and the terminal is revealed +
// focused as soon as the shell reaches final size (before the
// greeting/keyboard animation finishes) instead of after it.
export function buildShell(): void {
    prepareEarlyTerminal();
    const shell = document.getElementById("main_shell") as HTMLElement;
    shell.insertAdjacentHTML(
        "beforebegin",
        `<section class="mod_column" id="mod_column_left">
        <h3 class="title"><p>PANEL</p><p>SYSTEM</p></h3>
    </section>`
    );
    shell.insertAdjacentHTML(
        "afterend",
        `<section class="mod_column" id="mod_column_right">
        <h3 class="title"><p>PANEL</p><p>NETWORK</p></h3>
    </section>`
    );
    // Filesystem/keyboard sections start hidden and zero-width:
    // body is a wrapping flex row centered on its contents, so a
    // full-width invisible keyboard (55.5vw) or the filesystem
    // margin would share the shell's row while it expands and
    // push the shell left of center until it wraps. Inline styles
    // are cleared at reveal, restoring the final layout.
    document.body.insertAdjacentHTML(
        "beforeend",
        `
    <section id="filesystem" style="width: 0px; margin-right: 0px;" class="${window.settings.hideDotfiles ? "hideDotfiles" : ""} ${window.settings.fsListView ? "list-view" : ""}">
    </section>
    <section id="keyboard" style="opacity:0; width: 0px; overflow: hidden;">
    </section>`
    );
}

export async function initKeyboard(): Promise<void> {
    // First use of the lazily loaded classes; the load started in
    // boot(), so this normally resolves immediately. A load
    // failure throws into reportBootFailure via initUI's caller
    // instead of hanging on the boot screen.
    await loadPanelClasses();
    try {
        // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
        window.keyboard = await Keyboard.create({
            layout: settings.keyboard,
            container: "keyboard",
        });
    } catch (err) {
        console.warn(
            `Keyboard layout "${settings.keyboard}" failed to load (${(err as Error).message}); using "en-US".`
        );
        settings.keyboard = "en-US";
        // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
        window.keyboard = await Keyboard.create({ layout: "en-US", container: "keyboard" });
    }
}

export function initPanels(): void {
    // Initialize modules
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.mods = {} as Mods;
    window.edexState.mods = window.mods;

    // Left column
    window.mods.clock = new Clock("mod_column_left");
    window.mods.sysinfo = new Sysinfo("mod_column_left");
    window.mods.hardwareInspector = new HardwareInspector("mod_column_left");
    window.mods.cpuinfo = new Cpuinfo("mod_column_left");
    window.mods.ramwatcher = new RAMwatcher("mod_column_left");
    window.mods.toplist = new Toplist("mod_column_left");

    // Right column
    window.mods.netstat = new Netstat("mod_column_right");
    window.mods.globe = new LocationGlobe("mod_column_right");
    window.mods.conninfo = new Conninfo("mod_column_right");

    // Fade-in animations
    document.querySelectorAll(".mod_column").forEach((e) => {
        e.setAttribute("class", "mod_column activated");
    });
    const left = document.querySelectorAll("#mod_column_left > div");
    const right = document.querySelectorAll("#mod_column_right > div");
    if (window.edexState.skipAnimation) {
        // Skipped: same final state, no staggered fade.
        left.forEach((e) => e.setAttribute("style", "animation-play-state: running;"));
        right.forEach((e) => e.setAttribute("style", "animation-play-state: running;"));
        return;
    }
    let i = 0;
    const x = setInterval(() => {
        if (window.edexState.skipAnimation) {
            // Skipped mid-fade: finish the rest at once.
            left.forEach((e) => e.setAttribute("style", "animation-play-state: running;"));
            right.forEach((e) => e.setAttribute("style", "animation-play-state: running;"));
            clearInterval(x);
        } else if (!left[i] && !right[i]) {
            clearInterval(x);
        } else {
            window.audioManager.panels.play();
            const leftPanel = left[i];
            const rightPanel = right[i];
            if (leftPanel) {
                leftPanel.setAttribute("style", "animation-play-state: running;");
            }
            if (rightPanel) {
                rightPanel.setAttribute("style", "animation-play-state: running;");
            }
            i++;
        }
    }, 500);
}

export function revealTerminal(): void {
    // Shell is at final size: fit + focus now, before the
    // greeting/keyboard animation completes, so the user can
    // type seconds earlier. Same end state as before.
    const mainTerm = window.term[0] as TerminalClientInstance;
    mainTerm.fit();
    // When animation is skipped, reveal can happen while the
    // shell's CSS size transition is still running and fit()
    // measures a near-zero box (observed: 3 columns, welcome
    // text wrapped per-character). Refit once layout settles;
    // harmless when not skipping (same dimensions, no resize).
    setTimeout(() => {
        if (window.term && window.term[0]) window.term[0].fit();
    }, 700);
    mainTerm.term.focus();
    // The honest user-facing milestone: "terminal usable" in the
    // main log is the socket connect while the shell was still
    // invisible, seconds before this reveal + focus.
    window.edex.app.bootTiming("terminal visible + focused", performance.now(), performance.timeOrigin);
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.onmouseup = () => {
        if (window.keyboard && window.keyboard.linkedToTerm)
            (window.term[window.currentTerm] as TerminalClientInstance).term.focus();
    };
    removeIntroSkip();
}

export async function initUI(): Promise<void> {
    buildShell();

    // Create + connect the terminal NOW, in parallel with the
    // intro animation delays below: the shell is invisible
    // (height/opacity 0) until the animation reveals it, so
    // appearance is unchanged but the socket/shell are ready
    // seconds earlier instead of after serial delays. Keyboard
    // creation overlaps the same delays.
    createMainTerminal();
    const keyboardReady = initKeyboard();
    keyboardReady.catch(() => {}); // awaited below; no unhandled rejection meanwhile

    await _delay(10);

    window.audioManager.expand.play();
    (document.getElementById("main_shell") as HTMLElement).setAttribute("style", "height:0%;margin-bottom:30vh;");

    await _delay(500);

    (document.getElementById("main_shell") as HTMLElement).setAttribute("style", "margin-bottom: 30vh;");
    (document.querySelector("#main_shell > h3.title") as HTMLElement).setAttribute("style", "");

    await _delay(700);

    (document.getElementById("main_shell") as HTMLElement).setAttribute("style", "opacity: 0;");
    await keyboardReady;
    await prepareEarlyTerminal();

    await _delay(10);

    (document.getElementById("main_shell") as HTMLElement).setAttribute("style", "");

    await _delay(270);

    const greeter = document.getElementById("main_shell_greeting") as HTMLElement;

    getDisplayName().then((user) => {
        greeter.append(document.createTextNode(user ? "Welcome back, " : "Welcome back"));
        if (user) {
            const em = document.createElement("em");
            em.textContent = user;
            greeter.appendChild(em);
        }
    });

    greeter.setAttribute("style", "opacity: 1;");

    (document.getElementById("filesystem") as HTMLElement).setAttribute("style", "");
    (document.getElementById("keyboard") as HTMLElement).setAttribute("style", "");
    (document.getElementById("keyboard") as HTMLElement).setAttribute("class", "animation_state_1");
    window.audioManager.keyboard.play();

    // Terminal reveal + focus ahead of the greeting/keyboard
    // animation tail (100+1000+100+400ms) and panel fade.
    revealTerminal();

    await _delay(100);

    (document.getElementById("keyboard") as HTMLElement).setAttribute("class", "animation_state_1 animation_state_2");

    await _delay(1000);

    greeter.setAttribute("style", "opacity: 0;");

    await _delay(100);

    (document.getElementById("keyboard") as HTMLElement).setAttribute("class", "");

    await _delay(400);

    greeter.remove();

    initPanels();

    await _delay(100);

    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.fsDisp = new FilesystemDisplay({
        parentId: "filesystem",
    });

    await _delay(200);

    (document.getElementById("filesystem") as HTMLElement).setAttribute("style", "opacity: 1;");

    // Sync fsDisp with the terminal cwd (early terminal creation
    // may have reported it before fsDisp existed; also covers
    // hot reload).
    (window.term[window.currentTerm] as TerminalClientInstance).resendCWD();

    await _delay(200);

    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.updateCheck = new UpdateChecker();
    // Final refit at settled layout (skip path especially).
    if (window.term && window.term[0]) window.term[0].fit();
}

// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.themeChanger = async (theme: string): Promise<void> => {
    await window.edex.settings.setThemeOverride(theme);
    setTimeout(() => {
        window.location.reload();
    }, 100);
};

// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.remakeKeyboard = async (layout?: string): Promise<void> => {
    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
    (document.getElementById("keyboard") as HTMLElement).innerHTML = "";
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.keyboard = await Keyboard.create({
        layout: layout || settings.keyboard,
        container: "keyboard",
    });
    await window.edex.settings.setKbOverride(layout);
};

// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.focusShellTab = async (tabIndex: number): Promise<void> => {
    window.audioManager.folder.play();

    const tabTerm = window.term[tabIndex];
    if (tabIndex !== window.currentTerm && tabTerm) {
        // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
        window.currentTerm = tabIndex;

        document.querySelectorAll(`ul#main_shell_tabs > li:not(:nth-child(${tabIndex + 1}))`).forEach((e) => {
            e.setAttribute("class", "");
        });
        (document.getElementById("shell_tab" + tabIndex) as HTMLElement).setAttribute("class", "active");

        document
            .querySelectorAll(`div#main_shell_innercontainer > pre:not(:nth-child(${tabIndex + 1}))`)
            .forEach((e) => {
                e.setAttribute("class", "");
            });
        (document.getElementById("terminal" + tabIndex) as HTMLElement).setAttribute("class", "active");

        tabTerm.fit();
        tabTerm.term.focus();
        tabTerm.resendCWD();

        window.fsDisp.followTab();
    } else if (tabIndex > 0 && tabIndex <= 4 && tabTerm !== null && typeof tabTerm !== "object") {
        window.term[tabIndex] = null;

        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        (document.getElementById("shell_tab" + tabIndex) as HTMLElement).innerHTML = "<p>LOADING...</p>";
        let res: TerminalSpawnResult;
        try {
            res = await window.edex.terminal.spawn();
        } catch (err) {
            res = { ok: false, error: (err as Error).message };
        }
        if (!res.ok) {
            console.warn(`Extra terminal spawn failed: ${res.error || "unknown error"}`);
            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
            (document.getElementById("shell_tab" + tabIndex) as HTMLElement).innerHTML = "<p>ERROR</p>";
            delete window.term[tabIndex]; // allow retry on next click
        } else {
            const port = res.port;

            const extraTerm = new TerminalClient({
                role: "client",
                parentId: "terminal" + tabIndex,
                ...(port !== undefined ? { port } : {}),
            });
            window.term[tabIndex] = extraTerm;
            extraTerm.onclose = () => {
                // Double-fire / stale-tab guard: only the terminal
                // still registered for this tab tears it down, once.
                if (window.term[tabIndex] !== extraTerm) return;
                delete window.term[tabIndex];
                extraTerm.onprocesschange = undefined;
                // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                (document.getElementById("shell_tab" + tabIndex) as HTMLElement).innerHTML = "<p>EMPTY</p>";
                // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                (document.getElementById("terminal" + tabIndex) as HTMLElement).innerHTML = "";
                (extraTerm.term as unknown as { dispose: () => void }).dispose();
                // Only a visible tab's disconnect moves focus; a
                // background tab dying must not yank the user away
                // from the tab they are looking at.
                if (window.currentTerm === tabIndex) window.useAppShortcut("PREVIOUS_TAB");
            };

            extraTerm.onprocesschange = (p) => {
                const label = document.createElement("p");
                label.textContent = `#${tabIndex + 1} - ${p}`;
                (document.getElementById("shell_tab" + tabIndex) as HTMLElement).replaceChildren(label);
            };

            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
            (document.getElementById("shell_tab" + tabIndex) as HTMLElement).innerHTML = `<p>::${port}</p>`;
            setTimeout(() => {
                window.focusShellTab(tabIndex);
            }, 500);
        }
    }
};

// Settings editor
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.toggleFullScreen = async (): Promise<void> => {
    const useFullscreen = await window.edex.window.toggleFullscreen();

    //Update settings
    window.lastWindowState["useFullscreen"] = useFullscreen;
};

// Display available keyboard shortcuts and custom shortcuts helper
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.openShortcutsHelp = (): void => {
    if (document.getElementById("settingsEditor")) return;

    const shortcutsDefinition: Record<string, string> = {
        COPY: "Copy selected buffer from the terminal.",
        PASTE: "Paste system clipboard to the terminal.",
        NEXT_TAB: "Switch to the next opened terminal tab (left to right order).",
        PREVIOUS_TAB: "Switch to the previous opened terminal tab (right to left order).",
        TAB_X: "Switch to terminal tab <strong>X</strong>, or create it if it hasn't been opened yet.",
        SETTINGS: "Open the settings editor.",
        SHORTCUTS: "List and edit available keyboard shortcuts.",
        FUZZY_SEARCH: "Search for entries in the current working directory.",
        FS_LIST_VIEW: "Toggle between list and grid view in the file browser.",
        FS_DOTFILES: "Toggle hidden files and directories in the file browser.",
        KB_PASSMODE:
            'Toggle the on-screen keyboard\'s "Password Mode", which allows you to safely<br>type sensitive information even if your screen might be recorded (disable visual input feedback).',
        DEV_DEBUG: "Open Chromium Dev Tools, for debugging purposes.",
        DEV_RELOAD: "Trigger front-end hot reload.",
    };

    let appList = "";
    window.shortcuts
        .filter((e) => e.type === "app")
        .forEach((cut) => {
            const action = cut.action.startsWith("TAB_") ? "TAB_X" : cut.action;

            appList += `<tr>
                        <td>${cut.enabled ? "YES" : "NO"}</td>
                        <td><input disabled type="text" maxlength=25 value="${window._escapeHtml(cut.trigger)}"></td>
                        <td>${shortcutsDefinition[action] || window._escapeHtml(action)}</td>
                    </tr>`;
        });

    let customList = "";
    window.shortcuts
        .filter((e) => e.type === "shell")
        .forEach((cut) => {
            customList += `<tr>
                            <td>${cut.enabled ? "YES" : "NO"}</td>
                            <td><input disabled type="text" maxlength=25 value="${window._escapeHtml(cut.trigger)}"></td>
                            <td>
                                <input disabled type="text" placeholder="Run terminal command..." value="${window._escapeHtml(cut.action)}">
                                <input disabled type="checkbox" name="shortcutsHelpNew_Enter" ${cut.linebreak ? "checked" : ""}>
                                <label for="shortcutsHelpNew_Enter">Enter</label>
                            </td>
                        </tr>`;
        });

    window.keyboard.detach();
    new Modal(
        {
            type: "custom",
            titleHtml: `Available Keyboard Shortcuts <i>(v${window._escapeHtml(edexAppInfo.version)})</i>`,
            html: `<h5>Using either the on-screen or a physical keyboard, you can use the following shortcuts:</h5>
                <details open id="shortcutsHelpAccordeon1">
                    <summary>Emulator shortcuts</summary>
                    <table class="shortcutsHelp">
                        <tr>
                            <th>Enabled</th>
                            <th>Trigger</th>
                            <th>Action</th>
                        </tr>
                        ${appList}
                    </table>
                </details>
                <br>
                <details id="shortcutsHelpAccordeon2">
                    <summary>Custom command shortcuts</summary>
                    <table class="shortcutsHelp">
                        <tr>
                            <th>Enabled</th>
                            <th>Trigger</th>
                            <th>Command</th>
                        <tr>
                       ${customList}
                    </table>
                </details>
                <br>`,
            buttons: [
                {
                    label: "Open Shortcuts File",
                    action: async () => {
                        await window.edex.shell.openPath(`${window.edexPaths.userData}/shortcuts.json`);
                        await window.edex.window.minimize();
                    },
                },
                { label: "Reload UI", action: () => window.location.reload() },
            ],
        },
        () => {
            window.keyboard.attach();
            (window.term[window.currentTerm] as TerminalClientInstance).term.focus();
        }
    );

    const wrap1 = document.getElementById("shortcutsHelpAccordeon1") as HTMLDetailsElement;
    const wrap2 = document.getElementById("shortcutsHelpAccordeon2") as HTMLDetailsElement;

    wrap1.addEventListener("toggle", () => {
        wrap2.open = !wrap1.open;
    });

    wrap2.addEventListener("toggle", () => {
        wrap1.open = !wrap2.open;
    });
};

// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.useAppShortcut = async (action: string): Promise<boolean> => {
    switch (action) {
        case "COPY":
            (window.term[window.currentTerm] as TerminalClientInstance).clipboard.copy();
            return true;
        case "PASTE":
            (window.term[window.currentTerm] as TerminalClientInstance).clipboard.paste();
            return true;
        case "NEXT_TAB":
            if (window.term[window.currentTerm + 1]) {
                window.focusShellTab(window.currentTerm + 1);
            } else if (window.term[window.currentTerm + 2]) {
                window.focusShellTab(window.currentTerm + 2);
            } else if (window.term[window.currentTerm + 3]) {
                window.focusShellTab(window.currentTerm + 3);
            } else if (window.term[window.currentTerm + 4]) {
                window.focusShellTab(window.currentTerm + 4);
            } else {
                window.focusShellTab(0);
            }
            return true;
        case "PREVIOUS_TAB": {
            const i = window.currentTerm || 4;
            if (window.term[i] && i !== window.currentTerm) {
                window.focusShellTab(i);
            } else if (window.term[i - 1]) {
                window.focusShellTab(i - 1);
            } else if (window.term[i - 2]) {
                window.focusShellTab(i - 2);
            } else if (window.term[i - 3]) {
                window.focusShellTab(i - 3);
            } else if (window.term[i - 4]) {
                window.focusShellTab(i - 4);
            }
            return true;
        }
        case "TAB_1":
            window.focusShellTab(0);
            return true;
        case "TAB_2":
            window.focusShellTab(1);
            return true;
        case "TAB_3":
            window.focusShellTab(2);
            return true;
        case "TAB_4":
            window.focusShellTab(3);
            return true;
        case "TAB_5":
            window.focusShellTab(4);
            return true;
        case "SETTINGS":
            window.openSettings();
            return true;
        case "SHORTCUTS":
            window.openShortcutsHelp();
            return true;
        case "FUZZY_SEARCH":
            await loadPanelClasses();
            // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
            window.activeFuzzyFinder = new FuzzyFinder();
            return true;
        case "FS_LIST_VIEW":
            window.fsDisp.toggleListview();
            return true;
        case "FS_DOTFILES":
            window.fsDisp.toggleHidedotfiles();
            return true;
        case "KB_PASSMODE":
            window.keyboard.togglePasswordMode();
            return true;
        case "DEV_DEBUG":
            await window.edex.window.toggleDevTools();
            return true;
        case "DEV_RELOAD":
            window.location.reload();
            return true;
        default:
            console.warn(`Unknown "${action}" app shortcut action`);
            return false;
    }
};

// Global keyboard shortcuts (main owns registration; the renderer only
// supplies the list and receives trigger events — see #361 for the
// blur/unregister, focus/re-register lifecycle).
let _shortcutRegisterErrorLogged = false;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.registerKeyboardShortcuts = async (): Promise<string[]> => {
    // Registration failure must never block boot/reveal or spam on
    // every focus event: log once, keep the UI usable without
    // global shortcuts.
    try {
        const { registered, failed } = await window.edex.shortcuts.registerAll(window.shortcuts);
        if (failed.length > 0) {
            console.warn(`Failed to register shortcuts: ${failed.join(", ")}`);
        }
        return registered;
    } catch (err) {
        if (!_shortcutRegisterErrorLogged) {
            _shortcutRegisterErrorLogged = true;
            console.warn(`Could not register shortcuts: ${(err as Error).message}`);
        }
        return [];
    }
};

// Trigger dispatch: app actions go through the existing useAppShortcut
// switch; shell commands are written into the active terminal by the
// renderer, exactly as before (main never executes them).
window.edex.shortcuts.onTrigger((shortcut) => {
    if (shortcut.type === "app") {
        window.useAppShortcut(shortcut.action);
    } else if (shortcut.type === "shell") {
        const fn = shortcut.linebreak ? "writelr" : "write";
        (window.term[window.currentTerm] as TerminalClientInstance)[fn](shortcut.action);
    } else {
        console.warn(`${(shortcut as unknown as { trigger: string }).trigger} has unknown type`);
    }
});

// See #361
window.addEventListener("focus", () => {
    window.registerKeyboardShortcuts();
});

window.addEventListener("blur", () => {
    window.edex.shortcuts.unregisterAll();
});

// Prevent showing menu, exiting fullscreen or app with keyboard shortcuts
document.addEventListener("keydown", (e) => {
    if (e.key === "Alt") {
        e.preventDefault();
    }
    if (e.code.startsWith("Alt") && e.ctrlKey && e.shiftKey) {
        e.preventDefault();
    }
    if (e.key === "F11" && !settings.allowWindowed) {
        e.preventDefault();
    }
    if (e.code === "KeyD" && e.ctrlKey) {
        e.preventDefault();
    }
    if (e.code === "KeyA" && e.ctrlKey) {
        e.preventDefault();
    }
});

// Fix #265
window.addEventListener("keyup", (e) => {
    if (edexAppInfo.platform === "win32" && e.key === "F4" && e.altKey === true) {
        window.edex.app.quit();
    }
});

// Resize terminal with window
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.onresize = () => {
    if (typeof window.currentTerm !== "undefined") {
        const activeTerm = window.term[window.currentTerm];
        if (typeof activeTerm !== "undefined" && activeTerm !== null) {
            activeTerm.fit();
        }
    }
};

// See #413
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.resizeTimeout = null;
window.edex.window.onResize(() => {
    if (settings.keepGeometry === false) return;
    clearTimeout(window.resizeTimeout ?? undefined);
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.resizeTimeout = setTimeout(async () => {
        if (await window.edex.window.isFullscreen()) return false;
        if (await window.edex.window.isMaximized()) {
            await window.edex.window.unmaximize();
            await window.edex.window.setFullscreen(true);
            return false;
        }

        const size = await window.edex.window.getSize();

        if (size[0] >= size[1]) {
            await window.edex.window.setSize(size[0], parseInt(String((size[0] * 9) / 16)));
        } else {
            await window.edex.window.setSize(size[1], parseInt(String((size[1] * 9) / 16)));
        }
    }, 100);
});

window.edex.window.onLeaveFullscreen(() => {
    window.edex.window.setSize(960, 540);
});

// Classic-script compatibility: top-level function declarations
// used to land on window implicitly, and renderer/bootLog.ts
// still calls initUI/reportBootFailure/initGraphicalErrorHandling/
// waitForFonts as bare globals. Publish the same names explicitly;
// module evaluation reaches here synchronously, before boot()'s
// first await resolves, so no caller can observe them missing.
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.installIntroSkip = installIntroSkip;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.removeIntroSkip = removeIntroSkip;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.boot = boot;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.reportBootFailure = reportBootFailure;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.initGraphicalErrorHandling = initGraphicalErrorHandling;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.waitForFonts = waitForFonts;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.loadPanelClasses = loadPanelClasses;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.prepareEarlyTerminal = prepareEarlyTerminal;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.createMainTerminal = createMainTerminal;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.buildShell = buildShell;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.initKeyboard = initKeyboard;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.initPanels = initPanels;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.revealTerminal = revealTerminal;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.initUI = initUI;
