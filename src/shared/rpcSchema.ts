// RPC contract between the Bun main process and the webview.
//
// Transport: the window.edex surface (14 namespaces, 73 methods)
// rides inside three generic envelopes (edexInvoke / edexSend /
// edexPush) so bridge handlers keep their (namespace, method,
// ...args) shape. Payload caps and unknown-method rejection live
// in src/main/rpcRegistry.ts, mirroring the old ipcGuard checks.
//
// Contract: EdexBridgeContract below types every namespace
// method's params and response. src/renderer/edexAdapter.ts is
// checked against it, and boot.ts publishes window.edex with the
// same type, so a renamed method or wrong argument is a compile
// error on the renderer side. Main-side handlers are registered
// by name and validate payloads at runtime (valibot/ipcGuard);
// the contract is the shared source of truth for the shapes.
//
// Type-only imports: erased at build time, so this file compiles
// in both the main (electrobun/main) and view (electrobun/view)
// bundles without pulling either runtime into the other.
import type { RPCSchema } from "electrobun/main";
import type { Settings, WindowState } from "../lib/settingsSchema.js";
import type { ShortcutEntry } from "../lib/shortcutsSchema.js";

// Settings as the renderer sees them: the valibot Settings shape
// (InferOutput of settingsSchema) with the keys main's defaults
// (lib/bootDefaults) plus boot()'s argv overrides guarantee
// present. Everything else stays optional exactly as in the
// schema.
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
// validates it; the index signatures keep extra theme keys legal.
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
    runtimeVersion: string;
    platform: string;
    isArch: boolean;
    terminalPort: number;
    argv: { nointro: boolean; nocursor: boolean };
    [key: string]: unknown;
}

export interface TerminalSpawnResult {
    ok: boolean;
    port?: number;
    error?: string;
}

export interface FsDirEntry {
    name: string;
    path: string;
    lstatFailed?: boolean;
    mtimeMs?: number;
    isDirectory?: boolean;
    isSymbolicLink?: boolean;
    isFile?: boolean;
    size?: number;
    [key: string]: unknown;
}

// The full window.edex surface. Invoke methods return promises;
// send methods are fire-and-forget; on* methods subscribe to a
// push channel and return an unsubscribe function. Payloads that
// are genuinely open-ended (sysinfo results, geo lookup, bundled
// asset JSON) stay unknown and are narrowed by their consumers.
export interface EdexBridgeContract {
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
        setThemeOverride: (name: string | null | undefined) => Promise<unknown>;
        setKbOverride: (name: string | null | undefined) => Promise<unknown>;
    };
    assets: {
        listThemes: () => Promise<string[]>;
        listKeyboards: () => Promise<string[]>;
        getTheme: (name: string) => Promise<ThemeInput>;
        getKeyboardLayout: (name: string) => Promise<Record<string, Array<Record<string, string>>>>;
        getBootLog: () => Promise<string[]>;
        getDisplayName: () => Promise<string | null>;
        getIcons: (names: string[]) => Promise<Record<string, { width: number; height: number; svg: string }>>;
        matchIcons: (names: string[]) => Promise<string[]>;
    };
    log: {
        log: (level: string, message: string) => void;
    };
    sysinfo: {
        call: (type: string, ...args: unknown[]) => Promise<unknown>;
        subscribe: () => void;
        setActive: (active: boolean) => void;
        setIface: (iface: unknown) => void;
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
        setFullscreen: (on: boolean, persist?: boolean) => Promise<unknown>;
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
        getExternalIp: (localAddress: unknown) => Promise<string>;
        ping: (target: string, port: number, localAddress: unknown) => Promise<number>;
    };
    fs: {
        listDir: (dirPath: string) => Promise<FsDirEntry[]>;
        grantMount: (dirPath: string) => Promise<unknown>;
        watchDir: (dirPath: string) => Promise<unknown>;
        onFsChanged: (handler: (eventType: string) => void) => () => void;
        unwatch: () => Promise<unknown>;
        exists: (path: string) => Promise<boolean>;
        readFile: (path: string, encoding: string) => Promise<string>;
        readFileBytes: (path: string) => Promise<Uint8Array>;
        mediaUrl: (path: string) => Promise<string>;
        writeFile: (path: string, content: string) => Promise<unknown>;
        getParentDir: (path: string) => Promise<string>;
        resolvePath: (base: string, ...parts: string[]) => Promise<string>;
        lookupMime: (ext: string) => Promise<string | false>;
        getMimeCharset: (type: string) => Promise<string | false>;
    };
}

export interface EdexEnvelope {
    ns: string;
    method: string;
    args: unknown[];
}

export interface EdexPush {
    channel: string;
    args: unknown[];
}

export type AppRPC = {
    bun: RPCSchema<{
        requests: {
            edexInvoke: { params: EdexEnvelope; response: unknown };
        };
        messages: {
            edexSend: EdexEnvelope;
        };
    }>;
    webview: RPCSchema<{
        requests: Record<never, { params: unknown; response: unknown }>;
        messages: {
            edexPush: EdexPush;
        };
    }>;
};
