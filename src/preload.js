// Preload script — the ONLY bridge between the sandboxed renderer and
// the main process (Approach C, Phase 5a). Thin by design: every method
// is a one-line ipcRenderer.invoke/send/on wrapper around a named
// `edex:<namespace>:<method>` channel. No business logic, no imports of
// app code, no Buffer / setImmediate / require("events"|"timers"|"url")
// / fs / path / process here — Electron 45 sandboxed preloads lose those
// globals, so this file must stay a dependency-free shim. The whole
// `ipcRenderer` is NEVER exposed (it arrives as an empty object over
// contextBridge since Electron 29, and exposing it would hand the
// renderer arbitrary main-process messaging).
// Plain JS (not .ts): the esbuild step that would compile a TS preload
// does not exist yet in this repo; see LEDGER.md.
const { contextBridge, ipcRenderer, webFrame } = require("electron");

// Fix #265 (double-tap zoom on touchscreens), moved here from
// _renderer.js — webFrame is only available in the preload.
webFrame.setVisualZoomLevelLimits(1, 1);

function invoke(namespace, method, ...args) {
    return ipcRenderer.invoke(`edex:${namespace}:${method}`, ...args);
}

function send(namespace, method, ...args) {
    ipcRenderer.send(`edex:${namespace}:${method}`, ...args);
}

function subscribe(channel, handler) {
    const listener = (_event, ...args) => handler(...args);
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
        bootTiming: (label, rendererMs, timeOrigin) => send("app", "bootTiming", label, rendererMs, timeOrigin),
    },
    settings: {
        getSettings: () => invoke("settings", "getSettings"),
        saveSettings: (settings) => invoke("settings", "saveSettings", settings),
        getShortcuts: () => invoke("settings", "getShortcuts"),
        getWindowState: () => invoke("settings", "getWindowState"),
        getThemeOverride: () => invoke("settings", "getThemeOverride"),
        setThemeOverride: (name) => invoke("settings", "setThemeOverride", name),
        getKbOverride: () => invoke("settings", "getKbOverride"),
        setKbOverride: (name) => invoke("settings", "setKbOverride", name),
    },
    assets: {
        listThemes: () => invoke("assets", "listThemes"),
        listKeyboards: () => invoke("assets", "listKeyboards"),
        getTheme: (name) => invoke("assets", "getTheme", name),
        getKeyboardLayout: (name) => invoke("assets", "getKeyboardLayout", name),
        getBootLog: () => invoke("assets", "getBootLog"),
        getDisplayName: () => invoke("assets", "getDisplayName"),
        readBundledAsset: (relPath) => invoke("assets", "readBundledAsset", relPath),
        getIcons: (names) => invoke("assets", "getIcons", names),
        getGridData: () => invoke("assets", "getGridData"),
        matchIcons: (names) => invoke("assets", "matchIcons", names),
    },
    log: {
        log: (type, content) => send("log", "log", type, content),
    },
    sysinfo: {
        call: (type, ...args) => invoke("sysinfo", "call", type, ...args),
        // Aggregated polling (Phase 12b): main pushes changed
        // values on edex:sysinfo:update while subscribed+visible.
        subscribe: () => send("sysinfo", "subscribe"),
        setActive: (active) => send("sysinfo", "setActive", active),
        setIface: (iface) => send("sysinfo", "setIface", iface),
        onUpdate: (handler) => subscribe("edex:sysinfo:update", handler),
    },
    terminal: {
        spawn: () => invoke("terminal", "spawn"),
        getConnection: (port) => invoke("terminal", "getConnection", port),
        send: (port, ...args) => send("terminal", "send", port, ...args),
        onMessage: (port, handler) => subscribe(`terminal_channel-${port}`, handler),
        computeColors: (colorFilter, themeColor) => invoke("terminal", "computeColors", colorFilter, themeColor),
    },
    window: {
        toggleFullscreen: () => invoke("window", "toggleFullscreen"),
        setFullscreen: (on) => invoke("window", "setFullscreen", on),
        isFullscreen: () => invoke("window", "isFullscreen"),
        minimize: () => invoke("window", "minimize"),
        setSize: (w, h) => invoke("window", "setSize", w, h),
        getSize: () => invoke("window", "getSize"),
        isMaximized: () => invoke("window", "isMaximized"),
        unmaximize: () => invoke("window", "unmaximize"),
        toggleDevTools: () => invoke("window", "toggleDevTools"),
        onResize: (handler) => subscribe("edex:window:resize", handler),
        onLeaveFullscreen: (handler) => subscribe("edex:window:leave-full-screen", handler),
    },
    shortcuts: {
        registerAll: (shortcuts) => invoke("shortcuts", "registerAll", shortcuts),
        unregisterAll: () => invoke("shortcuts", "unregisterAll"),
        onTrigger: (handler) => subscribe("edex:shortcuts:trigger", handler),
    },
    clipboard: {
        readText: () => invoke("clipboard", "readText"),
        writeText: (text) => invoke("clipboard", "writeText", text),
    },
    shell: {
        openExternal: (url) => invoke("shell", "openExternal", url),
        openPath: (path) => invoke("shell", "openPath", path),
    },
    update: {
        checkForUpdate: () => invoke("update", "checkForUpdate"),
    },
    geo: {
        lookup: (ip) => invoke("geo", "lookup", ip),
        ready: () => invoke("geo", "ready"),
    },
    net: {
        getExternalIp: (localAddress) => invoke("net", "getExternalIp", localAddress),
        ping: (target, port, localAddress) => invoke("net", "ping", target, port, localAddress),
    },
    fs: {
        listDir: (dirPath) => invoke("fs", "listDir", dirPath),
        grantMount: (dirPath) => invoke("fs", "grantMount", dirPath),
        watchDir: (dirPath) => invoke("fs", "watchDir", dirPath),
        onFsChanged: (handler) => subscribe("edex:fs:changed", handler),
        unwatch: () => invoke("fs", "unwatch"),
        exists: (path) => invoke("fs", "exists", path),
        readFile: (path, encoding) => invoke("fs", "readFile", path, encoding),
        readFileBytes: (path) => invoke("fs", "readFileBytes", path),
        writeFile: (path, content) => invoke("fs", "writeFile", path, content),
        getParentDir: (path) => invoke("fs", "getParentDir", path),
        resolvePath: (base, ...parts) => invoke("fs", "resolvePath", base, ...parts),
        lookupMime: (ext) => invoke("fs", "lookupMime", ext),
        getMimeCharset: (type) => invoke("fs", "getMimeCharset", type),
    },
});
