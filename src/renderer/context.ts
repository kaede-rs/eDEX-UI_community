// Shared renderer-shell context: window publication types, the
// security/escape helpers published on window, the edexState
// home, and the boot-time runtime holder (paths/app info).
// Split out of boot.ts so panels/keyboard/initUI can import the
// shared surface without a cycle back into the boot sequence.
import type { WindowState } from "../lib/settingsSchema.js";
import type {
    EdexAppInfo,
    EdexBridgeContract,
    EdexPaths,
    RendererSettings,
    RendererShortcut,
    Theme,
    ThemeInput,
} from "../shared/rpcSchema.js";
import type { AudioManager } from "./audiofx.js";
import type { UpdateChecker } from "./updateChecker.js";
import type { Modal } from "./components/modalApi.js";
import type { filesystem } from "./components/filesystemState.js";
import type { KeyboardApi } from "./components/keyboardState.js";
import type { TerminalClientHandle } from "./components/TerminalClient.svelte";
import type { FuzzyFinderHandle } from "./components/FuzzyFinder.svelte";

export type { EdexAppInfo, EdexPaths, RendererSettings, RendererShortcut, Theme, ThemeInput };

// Interim shared-state home (see below); mirrored settings/theme/
// mods carry the same types as their window publications.
export interface EdexState {
    skipAnimation: boolean;
    settings?: RendererSettings;
    theme?: Theme;
    mods?: Mods;
    _skipIntro?: () => void;
}

// Panel component instances created by initPanels(), in creation
// order. netstat/globe replace their entry with a compat object
// (live getters) on mount; other panels are reached only via DOM.
export interface Mods {
    clock: unknown;
    sysinfo: unknown;
    hardwareInspector: unknown;
    cpuinfo: unknown;
    ramwatcher: unknown;
    toplist: unknown;
    netstat: {
        offline: boolean;
        iface: string | null;
        ipinfo: unknown;
        geoLookup: (ip: string) => Promise<unknown>;
        updateInfo: () => Promise<void>;
    };
    globe: { addTemporaryConnectedMarker: (ip: string) => void; _animate: () => void };
    conninfo: unknown;
}

// The window.edex contract lives in src/shared/rpcSchema.ts
// (EdexBridgeContract); edexAdapter is checked against it.
export type EdexBridge = EdexBridgeContract;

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

// Window publications owned by the renderer shell modules
// (producer side). src/types/globals.d.ts only declares the
// globals no single module owns (si proxy, modal registry, UMD
// constructors, passwordMode).
declare global {
    interface Window {
        edex: EdexBridge;
        edexState: EdexState;
        eval: (code?: string) => never;
        _escapeHtml: (text: unknown) => string;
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
        audioManager: InstanceType<typeof AudioManager> & AudioManagerSounds;
        _loadTheme: (theme: ThemeInput) => Promise<void>;
        theme: Theme;
        termColors: Record<string, string> | undefined;
        edexErrorsModals: Modal[];
        openSettings: () => Promise<void>;
        writeFile: (path: string) => Promise<void>;
        writeSettingsFile: () => Promise<void>;
        term: Record<number, TerminalClientHandle | null | undefined>;
        currentTerm: number;
        keyboard: KeyboardApi;
        mods: Mods;
        fsDisp: typeof filesystem;
        updateCheck: InstanceType<typeof UpdateChecker>;
        themeChanger: (name: string) => void;
        remakeKeyboard: (name: string) => void;
        focusShellTab: (tabIndex: number) => Promise<void>;
        toggleFullScreen: () => Promise<void>;
        openShortcutsHelp: () => void;
        useAppShortcut: (action: string) => void;
        activeFuzzyFinder: FuzzyFinderHandle;
        registerKeyboardShortcuts: () => Promise<string[]>;
        resizeTimeout: ReturnType<typeof setTimeout> | null;
        // Shell functions published for bare-global callers
        // (BootLog's timed sequence calls four of these).
        installIntroSkip: () => void;
        removeIntroSkip: () => void;
        boot: () => Promise<void>;
        reportBootFailure: (err: unknown) => void;
        initGraphicalErrorHandling: () => void;
        waitForFonts: () => Promise<FontFaceSet>;
        loadPanelClasses: () => Promise<unknown[]>;
        prepareEarlyTerminal: () => Promise<void> | null;
        createMainTerminal: () => void;
        buildShell: () => void;
        initKeyboard: () => Promise<void>;
        initPanels: () => void;
        revealTerminal: () => void;
        initUI: () => Promise<void>;
    }
}

// Single interim home for shared renderer state. settings
// (boot), theme (_loadTheme) and mods (initPanels) are mirrored
// here at assignment; skipAnimation is the intro-skip flag.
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
export const _delay = (ms: number): Promise<void> => {
    // Animation skip: any key/click during intro/initUI sets
    // edexState.skipAnimation; remaining animation delays then
    // resolve immediately and the same final UI is reached.
    if (window.edexState && window.edexState.skipAnimation) return Promise.resolve();
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._delay = _delay;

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
// via window.edex (edexAdapter); nothing in the renderer requires
// Node anymore. window.settings / window.shortcuts /
// window.lastWindowState are plain in-memory copies, loaded in
// boot() and persisted via the bridge.
// Assigned in boot() before any use; the null initial values are
// the classic script's, kept so pre-boot reads fail identically.
export const runtime: { paths: EdexPaths; appInfo: EdexAppInfo } = {
    paths: null as unknown as EdexPaths,
    appInfo: null as unknown as EdexAppInfo,
};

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
