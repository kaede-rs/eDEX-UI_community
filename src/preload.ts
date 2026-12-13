// Preload script — the ONLY bridge between the sandboxed renderer and
// the main process. Thin by design: every method
// is a one-line ipcRenderer.invoke/send/on wrapper around a named
// `edex:<namespace>:<method>` channel. No business logic, no imports of
// app code, no Buffer / setImmediate / require("events"|"timers"|"url")
// / fs / path / process here — Electron 45 sandboxed preloads lose those
// globals, so this file must stay a dependency-free shim. The whole
// `ipcRenderer` is NEVER exposed (it arrives as an empty object over
// contextBridge since Electron 29, and exposing it would hand the
// renderer arbitrary main-process messaging).
// TypeScript source, bundled to the committed src/preload.cjs with
// Bun.build (--format cjs --external electron; `bun run
// build:preload`): sandboxed preloads cannot be ESM, and the
// generated file is committed so a source launch (`electron src`)
// and the packaged build both find it without a build step. Keep
// this file dependency-free apart from electron so the bundle
// stays a single self-contained CJS file.
import { contextBridge, ipcRenderer, webFrame } from "electron";

// Fix #265 (double-tap zoom on touchscreens), moved here from
// _renderer.js — webFrame is only available in the preload.
webFrame.setVisualZoomLevelLimits(1, 1);

function invoke(namespace: string, method: string, ...args: unknown[]): Promise<unknown> {
    return ipcRenderer.invoke(`edex:${namespace}:${method}`, ...args);
}

function send(namespace: string, method: string, ...args: unknown[]): void {
    ipcRenderer.send(`edex:${namespace}:${method}`, ...args);
}

type Handler = (...args: unknown[]) => void;

function subscribe(channel: string, handler: Handler): () => void {
    const listener = (_event: unknown, ...args: unknown[]) => handler(...args);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld("edex", {
    app: {
        getAppInfo: () => invoke("app", "getAppInfo"),
        getPaths: () => invoke("app", "getPaths"),
        focus: () => send("app", "focus"),
        quit: () => send("app", "quit"),
        relaunch: () => send("app", "relaunch"),
        getUptime: () => invoke("app", "getUptime"),
        getAllDisplays: () => invoke("app", "getAllDisplays"),
        bootTiming: (label: string, rendererMs: number, timeOrigin: number) =>
            send("app", "bootTiming", label, rendererMs, timeOrigin),
    },
    settings: {
        getSettings: () => invoke("settings", "getSettings"),
        saveSettings: (settings: unknown) => invoke("settings", "saveSettings", settings),
        getShortcuts: () => invoke("settings", "getShortcuts"),
        getWindowState: () => invoke("settings", "getWindowState"),
        getThemeOverride: () => invoke("settings", "getThemeOverride"),
        setThemeOverride: (name: string | null) => invoke("settings", "setThemeOverride", name),
        getKbOverride: () => invoke("settings", "getKbOverride"),
        setKbOverride: (name: string | null) => invoke("settings", "setKbOverride", name),
    },
    assets: {
        listThemes: () => invoke("assets", "listThemes"),
        listKeyboards: () => invoke("assets", "listKeyboards"),
        getTheme: (name: string) => invoke("assets", "getTheme", name),
        getKeyboardLayout: (name: string) => invoke("assets", "getKeyboardLayout", name),
        getBootLog: () => invoke("assets", "getBootLog"),
        getDisplayName: () => invoke("assets", "getDisplayName"),
        readBundledAsset: (relPath: string) => invoke("assets", "readBundledAsset", relPath),
        getIcons: (names: string[]) => invoke("assets", "getIcons", names),
        getGridData: () => invoke("assets", "getGridData"),
        matchIcons: (names: string[]) => invoke("assets", "matchIcons", names),
    },
    log: {
        log: (type: string, content: string) => send("log", "log", type, content),
    },
    sysinfo: {
        call: (type: string, ...args: unknown[]) => invoke("sysinfo", "call", type, ...args),
        // Aggregated polling: main pushes changed
        // values on edex:sysinfo:update while subscribed+visible.
        subscribe: () => send("sysinfo", "subscribe"),
        setActive: (active: boolean) => send("sysinfo", "setActive", active),
        setIface: (iface: unknown) => send("sysinfo", "setIface", iface),
        onUpdate: (handler: Handler) => subscribe("edex:sysinfo:update", handler),
    },
    terminal: {
        spawn: () => invoke("terminal", "spawn"),
        getConnection: (port: number) => invoke("terminal", "getConnection", port),
        send: (port: number, ...args: unknown[]) => send("terminal", "send", port, ...args),
        onMessage: (port: number, handler: Handler) => subscribe(`terminal_channel-${port}`, handler),
        computeColors: (colorFilter: unknown, themeColor: string) =>
            invoke("terminal", "computeColors", colorFilter, themeColor),
    },
    window: {
        toggleFullscreen: () => invoke("window", "toggleFullscreen"),
        setFullscreen: (on: boolean) => invoke("window", "setFullscreen", on),
        isFullscreen: () => invoke("window", "isFullscreen"),
        minimize: () => invoke("window", "minimize"),
        setSize: (w: number, h: number) => invoke("window", "setSize", w, h),
        getSize: () => invoke("window", "getSize"),
        isMaximized: () => invoke("window", "isMaximized"),
        unmaximize: () => invoke("window", "unmaximize"),
        toggleDevTools: () => invoke("window", "toggleDevTools"),
        onResize: (handler: Handler) => subscribe("edex:window:resize", handler),
        onLeaveFullscreen: (handler: Handler) => subscribe("edex:window:leave-full-screen", handler),
    },
    shortcuts: {
        registerAll: (shortcuts: unknown) => invoke("shortcuts", "registerAll", shortcuts),
        unregisterAll: () => invoke("shortcuts", "unregisterAll"),
        onTrigger: (handler: Handler) => subscribe("edex:shortcuts:trigger", handler),
    },
    clipboard: {
        readText: () => invoke("clipboard", "readText"),
        writeText: (text: string) => invoke("clipboard", "writeText", text),
    },
    shell: {
        openExternal: (url: string) => invoke("shell", "openExternal", url),
        openPath: (path: string) => invoke("shell", "openPath", path),
    },
    update: {
        checkForUpdate: () => invoke("update", "checkForUpdate"),
    },
    geo: {
        lookup: (ip: string) => invoke("geo", "lookup", ip),
        ready: () => invoke("geo", "ready"),
    },
    net: {
        getExternalIp: (localAddress: unknown) => invoke("net", "getExternalIp", localAddress),
        ping: (target: string, port: number, localAddress: unknown) =>
            invoke("net", "ping", target, port, localAddress),
    },
    fs: {
        listDir: (dirPath: string) => invoke("fs", "listDir", dirPath),
        grantMount: (dirPath: string) => invoke("fs", "grantMount", dirPath),
        watchDir: (dirPath: string) => invoke("fs", "watchDir", dirPath),
        onFsChanged: (handler: Handler) => subscribe("edex:fs:changed", handler),
        unwatch: () => invoke("fs", "unwatch"),
        exists: (path: string) => invoke("fs", "exists", path),
        readFile: (path: string, encoding: string) => invoke("fs", "readFile", path, encoding),
        readFileBytes: (path: string) => invoke("fs", "readFileBytes", path),
        writeFile: (path: string, content: string) => invoke("fs", "writeFile", path, content),
        getParentDir: (path: string) => invoke("fs", "getParentDir", path),
        resolvePath: (base: string, ...parts: string[]) => invoke("fs", "resolvePath", base, ...parts),
        lookupMime: (ext: string) => invoke("fs", "lookupMime", ext),
        getMimeCharset: (type: string) => invoke("fs", "getMimeCharset", type),
    },
});
