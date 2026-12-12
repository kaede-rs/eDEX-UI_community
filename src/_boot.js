const signale = require("signale");
const { app, BrowserWindow, dialog, shell, clipboard, globalShortcut, screen } = require("electron");

process.on("uncaughtException", (e) => {
    signale.fatal(e);
    dialog.showErrorBox("eDEX-UI crashed", e.message || "Cannot retrieve error message.");
    if (tty) {
        tty.close();
    }
    if (extraTtys) {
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

signale.time("Startup");

const electron = require("electron");
const ipc = electron.ipcMain;
const path = require("path");
const url = require("url");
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
const { validateSettings, validateWindowState } = require("./lib/validateSettings.js");
const { planWindowGeometry, needsGeometryFallback } = require("./lib/windowGeometry.js");
const { migrateSettingsCwd } = require("./lib/migrateCwd.js");
const matchIcon = require("./assets/misc/file-icons-match.js");
const fileIcons = require("./assets/icons/file-icons.json");
const Terminal = require("./classes/terminal.class.js").Terminal;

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
    try {
        return readJsonFile(settingsFile);
    } catch {
        return {};
    }
}

function isPathWithin(child, parent) {
    const rel = path.relative(path.resolve(parent), path.resolve(child));
    return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

// Bridge rule (§1.2 rule 4): validation failures are rejected with a plain
// error and logged via signale.warn — never silently coerced.
function reject(message) {
    signale.warn(`Bridge validation: ${message}`);
    throw new Error(message);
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

function getWin() {
    if (!win || win.isDestroyed()) throw new Error("window not created yet");
    return win;
}

// app
ipc.handle("edex:app:getAppInfo", () => {
    let isArch = false;
    try {
        isArch =
            process.platform === "linux" &&
            fs.existsSync("/etc/os-release") &&
            fs.readFileSync("/etc/os-release", "utf-8").includes("arch");
    } catch {
        // Not Arch, or /etc/os-release unreadable — not an error.
    }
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
    };
});
ipc.handle("edex:app:getPaths", () => ({
    userData: app.getPath("userData"),
    themesDir,
    // The const is named kblayoutsDir in _boot.js; the bridge property
    // stays keyboardsDir (what the renderer reads).
    keyboardsDir: kblayoutsDir,
    fontsDir,
    geoIPCacheDir: path.join(app.getPath("userData"), "geoIPcache"),
}));
ipc.handle("edex:app:getUptime", () => require("os").uptime());
ipc.handle("edex:app:getPlatform", () => process.platform);
ipc.handle("edex:app:getAllDisplays", () => screen.getAllDisplays());
ipc.on("edex:app:focus", () => {
    if (win && !win.isDestroyed()) win.focus();
});
ipc.on("edex:app:quit", () => app.quit());
ipc.on("edex:app:relaunch", () => {
    app.relaunch();
    app.exit(0);
});

// settings
// Strict validation (§2.2) lives in lib/validateSettings.js (pure,
// unit-tested); here it is only wired to the signale.warn + reject
// behaviour the bridge rules require.
ipc.handle("edex:settings:getSettings", () => readSettingsSync());
ipc.handle("edex:settings:saveSettings", (e, settings) => {
    try {
        validateSettings(settings);
    } catch (err) {
        reject(err.message);
    }
    fs.writeFileSync(settingsFile, JSON.stringify(settings, "", 4));
    return true;
});
ipc.handle("edex:settings:getShortcuts", () => readJsonFile(shortcutsFile));
ipc.handle("edex:settings:getWindowState", () => readJsonFile(lastWindowStateFile));
ipc.handle("edex:settings:saveWindowState", (e, state) => {
    try {
        validateWindowState(state);
    } catch (err) {
        reject(err.message);
    }
    fs.writeFileSync(lastWindowStateFile, JSON.stringify(state, "", 4));
    return true;
});

// assets
ipc.handle("edex:assets:listThemes", () =>
    fs
        .readdirSync(themesDir)
        .filter((f) => f.endsWith(".json"))
        .map((f) => f.replace(".json", ""))
);
ipc.handle("edex:assets:listKeyboards", () =>
    fs
        .readdirSync(kblayoutsDir)
        .filter((f) => f.endsWith(".json"))
        .map((f) => f.replace(".json", ""))
);
ipc.handle("edex:assets:getTheme", (e, name) => {
    requireName(name, "theme name");
    return readJsonFile(path.join(themesDir, `${name}.json`));
});
ipc.handle("edex:assets:getKeyboardLayout", (e, name) => {
    requireName(name, "keyboard layout name");
    return readJsonFile(path.join(kblayoutsDir, `${name}.json`));
});
ipc.handle("edex:assets:getBootLog", () =>
    fs.readFileSync(path.join(__dirname, "assets", "misc", "boot_log.txt"), "utf-8").split("\n")
);
// No display_name.txt exists: the display name comes from settings.username
// or the `username` package (see _renderer.js getDisplayName). Main owns
// the package call; the renderer checks settings.username first.
ipc.handle("edex:assets:getDisplayName", async () => {
    try {
        // username 7 is ESM-only with named exports only (no default
        // export): `username`, not the 5.x default call.
        const { username } = await import("username");
        return await username();
    } catch {
        return null;
    }
});
ipc.handle("edex:assets:readBundledAsset", (e, relPath) => {
    // Allowlist only (§2.3): bundled assets under misc/vendor/icons, one
    // level deep, no "..", no absolute paths.
    if (typeof relPath !== "string" || !/^assets\/(misc|vendor|icons)\/[A-Za-z0-9._-]+$/.test(relPath)) {
        reject("invalid asset path");
    }
    return fs.readFileSync(path.join(__dirname, relPath), "utf-8");
});
ipc.handle("edex:assets:getFileIcons", () => fileIcons);
ipc.handle("edex:assets:matchIcons", (e, names) => {
    if (!Array.isArray(names)) reject("names must be an array");
    return names.map((n) => {
        if (typeof n !== "string") reject("icon names must be strings");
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
ipc.on("edex:log:log", (e, type, content) => {
    if (typeof type !== "string" || !LOG_TYPES.includes(type)) {
        signale.warn(`Bridge validation: unknown log type: ${String(type)}`);
        return;
    }
    signale[type](String(content).slice(0, 4096));
});

// terminal
ipc.handle("edex:terminal:computeColors", (e, colorFilter, themeColor) =>
    computeTerminalColors(colorFilter, themeColor)
);
// Forward renderer -> terminal-server messages. The server registered
// ipc.on("terminal_channel-<port>") and expects the real IpcMainEvent
// (it stores e.sender as its renderer), so re-emit with the same event.
// Validated (§2.6): port is an integer, the command is "Renderer startup"
// or "Resize", and Resize cols/rows are the zero-padded 3-digit strings
// the client sends.
ipc.on("edex:terminal:send", (e, port, ...args) => {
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
ipc.handle("edex:window:toggleFullscreen", () => {
    const w = getWin();
    const next = !w.isFullScreen();
    w.setFullScreen(next);
    // Persist via the same window-state file the renderer used to write
    // itself (§2.7) — main owns the file now.
    try {
        fs.writeFileSync(lastWindowStateFile, JSON.stringify({ useFullscreen: next }, "", 4));
    } catch (err) {
        signale.warn(`Could not persist window state: ${err.message}`);
    }
    return next;
});
ipc.handle("edex:window:setFullscreen", (e, on) => {
    if (typeof on !== "boolean") reject("setFullscreen argument must be a boolean");
    getWin().setFullScreen(on);
    return on;
});
ipc.handle("edex:window:isFullscreen", () => getWin().isFullScreen());
ipc.handle("edex:window:minimize", () => {
    getWin().minimize();
    return true;
});
ipc.handle("edex:window:setSize", (e, w, h) => {
    if (!Number.isInteger(w) || !Number.isInteger(h)) reject("setSize arguments must be integers");
    // Clamp to sane bounds (§2.7) and to the current display's work
    // area, so the renderer's 16:9 resize loop can never grow the
    // window past the output (Phase 8).
    const workArea = screen.getDisplayMatching(getWin().getBounds()).workArea;
    getWin().setSize(Math.min(workArea.width, Math.max(320, w)), Math.min(workArea.height, Math.max(320, h)));
    return true;
});
ipc.handle("edex:window:getSize", () => getWin().getSize());
ipc.handle("edex:window:isMaximized", () => getWin().isMaximized());
ipc.handle("edex:window:unmaximize", () => {
    getWin().unmaximize();
    return true;
});
ipc.handle("edex:window:toggleDevTools", () => {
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
ipc.handle("edex:shortcuts:registerAll", (e, shortcuts) => {
    if (!Array.isArray(shortcuts)) reject("shortcuts must be an array");
    globalShortcut.unregisterAll();
    const registered = [];
    const failed = [];
    for (const s of shortcuts) {
        if (!s || typeof s !== "object" || typeof s.trigger !== "string" || s.enabled === false) continue;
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
ipc.handle("edex:shortcuts:unregisterAll", () => {
    globalShortcut.unregisterAll();
    return true;
});

// clipboard
ipc.handle("edex:clipboard:readText", () => clipboard.readText());
ipc.handle("edex:clipboard:writeText", (e, text) => {
    if (typeof text !== "string") reject("clipboard text must be a string");
    clipboard.writeText(text);
    return true;
});

// shell
ipc.handle("edex:shell:openExternal", async (e, urlString) => {
    if (typeof urlString !== "string" || !/^https?:\/\//.test(urlString)) {
        reject("openExternal only allows http(s) URLs");
    }
    await shell.openExternal(urlString);
    return true;
});
ipc.handle("edex:shell:openPath", async (e, targetPath) => {
    requireAbsolutePath(targetPath, "openPath path");
    return shell.openPath(targetPath);
});

// update: mirrors UpdateChecker (renderer) — same host, path, UA — but the
// version comparison lives here, in the pure lib/updateStatus.js function
// (§2.11), so it is unit-testable. The renderer only renders the Modal.
// Logging goes through signale directly in main.
ipc.handle("edex:update:checkForUpdate", async () => {
    const current = app.getVersion();
    const options = {
        protocol: "https:",
        host: "api.github.com",
        path: "/repos/GitSquared/edex-ui/releases/latest",
        headers: { "User-Agent": "eDEX-UI UpdateChecker" },
    };
    return new Promise((resolve) => {
        const req = https.get(options, (res) => {
            let rawData = "";
            res.on("data", (chunk) => {
                rawData += chunk;
            });
            res.on("end", () => {
                try {
                    const release = JSON.parse(rawData);
                    const status = compareUpdateStatus(current, release.tag_name);
                    if (status === "latest") signale.info("UpdateChecker: Running latest version.");
                    else if (status === "dev") {
                        signale.info("UpdateChecker: Running an unreleased, development version.");
                    } else {
                        signale.info(`UpdateChecker: New version ${release.tag_name} available.`);
                    }
                    resolve({ status, tag: release.tag_name, url: release.html_url });
                } catch (err) {
                    signale.note("UpdateChecker: Could not fetch latest release from GitHub's API.");
                    signale.debug(`Error: ${err}`);
                    resolve({ status: "failed", error: String(err && err.message ? err.message : err) });
                }
            });
        });
        req.on("error", (err) => {
            signale.note("UpdateChecker: Could not fetch latest release from GitHub's API.");
            signale.debug(`Error: ${err}`);
            resolve({ status: "failed", error: String(err && err.message ? err.message : err) });
        });
    });
});

// geo: the MaxMind reader lives in lib/geoLookup.js (main side). The
// lookup returns the record's location (or null), exactly what the
// renderer consumed via `lookup.get(ip).location` (§2.12).
ipc.handle("edex:geo:lookup", async (e, ip) => {
    // IPv4 and IPv6 both occur (the external-IP service returns
    // whichever family the connection used). Private/invalid input
    // has no MaxMind record: return null quietly instead of rejecting
    // — netstat polls this and a rejection spammed the log every
    // cycle on a real machine (Phase 7).
    if (!isPublicIp(ip)) return null;
    const record = await geoLookup.lookup(ip).catch(() => null);
    return record && record.location ? record.location : null;
});
ipc.handle("edex:geo:ready", () => geoLookup.isReady());

// net: mirrors Netstat (renderer) — same myexternalip.com request and
// TCP-connect ping with process.hrtime(), same 1900ms timeout.
const netHttpsAgent = new https.Agent({ keepAlive: false, maxSockets: 10 });
ipc.handle("edex:net:getExternalIp", async (e, localAddress) => {
    if (typeof localAddress !== "string") reject("localAddress must be a string");
    return new Promise((resolve, reject) => {
        const req = https.get(
            {
                host: "myexternalip.com",
                port: 443,
                path: "/json",
                localAddress,
                agent: netHttpsAgent,
            },
            (res) => {
                let rawData = "";
                res.on("data", (chunk) => {
                    rawData += chunk;
                });
                res.on("end", () => {
                    try {
                        // Returns the IP string (§2.12); parse failure
                        // rejects so the renderer keeps its failedAttempts
                        // counting and the 2-strike drop.
                        resolve(JSON.parse(rawData).ip);
                    } catch (err) {
                        reject(err);
                    }
                });
            }
        );
        req.on("error", reject);
    });
});
ipc.handle("edex:net:ping", async (e, target, port, localAddress) => {
    if (typeof target !== "string") reject("ping target must be a string");
    if (!Number.isInteger(port) || port < 1 || port > 65535) reject("ping port must be an integer 1-65535");
    if (typeof localAddress !== "string") reject("ping localAddress must be a string");
    return new Promise((resolve, reject) => {
        const s = new net.Socket();
        const start = process.hrtime();
        s.connect({ port, host: target, localAddress, family: 4 }, () => {
            const timeArr = process.hrtime(start);
            resolve((timeArr[0] * 1e9 + timeArr[1]) / 1e6);
            s.destroy();
        });
        s.on("error", (err) => {
            s.destroy();
            reject(err);
        });
        s.setTimeout(1900, () => {
            s.destroy();
            reject(new Error("Socket timeout"));
        });
    });
});

// fs: directory listing / watching / read / write for the filesystem
// browser. Writes are deliberately narrowed (§2.13): only inside the
// directory the file browser last listed (tracked here in main) or under
// userData. The renderer used to write anywhere via raw fs; a save after
// navigating away from the file's directory is now denied — recorded
// narrowing, not a silent widening.
let fsWatcher = null;
let lastListedDir = null;
ipc.handle("edex:fs:listDir", async (e, dirPath) => {
    const resolved = requireAbsolutePath(dirPath, "listDir dirPath");
    lastListedDir = resolved;
    const entries = await fs.promises.readdir(resolved, { withFileTypes: true });
    const out = [];
    for (const entry of entries) {
        const full = path.join(resolved, entry.name);
        let lstat;
        try {
            lstat = await fs.promises.lstat(full);
        } catch {
            // lstat failed (EPERM/EBUSY, ...): the entry still shows up
            // as a hidden "system" entry in the renderer, exactly as the
            // old per-file lstat failure did — it is not dropped.
            out.push({ name: entry.name, path: full, lstatFailed: true });
            continue;
        }
        let targetIsDirectory = false;
        if (entry.isSymbolicLink()) {
            try {
                targetIsDirectory = (await fs.promises.stat(full)).isDirectory();
            } catch {
                // Dangling symlink: keep lstat facts only.
            }
        }
        out.push({
            name: entry.name,
            path: full,
            isDirectory: entry.isDirectory(),
            isFile: entry.isFile(),
            isSymbolicLink: entry.isSymbolicLink(),
            targetIsDirectory,
            size: lstat.size,
            mtimeMs: lstat.mtimeMs,
        });
    }
    return out;
});
ipc.handle("edex:fs:watchDir", (e, dirPath) => {
    const resolved = requireAbsolutePath(dirPath, "watchDir dirPath");
    lastListedDir = resolved;
    if (fsWatcher) {
        try {
            fsWatcher.close();
        } catch {
            // Already closed.
        }
        fsWatcher = null;
    }
    fsWatcher = fs.watch(resolved, (eventType, filename) => {
        if (win && !win.isDestroyed()) win.webContents.send("edex:fs:changed", eventType, filename);
    });
    return true;
});
ipc.handle("edex:fs:unwatch", () => {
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
ipc.handle("edex:fs:exists", async (e, targetPath) => {
    try {
        await fs.promises.access(requireAbsolutePath(targetPath, "exists path"));
        return true;
    } catch {
        return false;
    }
});
ipc.handle("edex:fs:readFile", async (e, targetPath, encoding) => {
    const resolved = requireAbsolutePath(targetPath, "readFile path");
    // Encoding allowlist (§2.13); the editor is text-only today.
    const enc = encoding === undefined ? "utf-8" : encoding;
    if (enc !== "utf-8" && enc !== "ascii" && enc !== "latin1")
        reject("readFile encoding must be utf-8, ascii or latin1");
    return fs.promises.readFile(resolved, enc);
});
ipc.handle("edex:fs:readFileBytes", async (e, targetPath) => {
    // Phase 6 (pdf.js 6): binary read for getDocument({ data }). The
    // Buffer is structured-cloned to a Uint8Array in the renderer.
    // Same path validation as readFile; no encoding, no text allowlist.
    const resolved = requireAbsolutePath(targetPath, "readFileBytes path");
    return fs.promises.readFile(resolved);
});
ipc.handle("edex:fs:writeFile", async (e, targetPath, content) => {
    const resolved = requireAbsolutePath(targetPath, "writeFile path");
    if (typeof content !== "string") reject("writeFile content must be a string");
    const allowedRoots = [path.resolve(app.getPath("userData"))];
    if (lastListedDir !== null) allowedRoots.push(lastListedDir);
    if (!allowedRoots.some((root) => isPathWithin(resolved, root))) {
        reject("writeFile denied: path is outside the last listed directory and userData");
    }
    await fs.promises.writeFile(resolved, content, "utf-8");
    return true;
});
ipc.handle("edex:fs:getParentDir", (e, targetPath) =>
    path.dirname(requireAbsolutePath(targetPath, "getParentDir path"))
);
ipc.handle("edex:fs:resolvePath", (e, base, ...parts) => {
    requireAbsolutePath(base, "resolvePath base");
    for (const part of parts) {
        if (typeof part !== "string") reject("resolvePath parts must be strings");
    }
    return path.resolve(base, ...parts);
});
ipc.handle("edex:fs:lookupMime", (e, ext) => {
    if (typeof ext !== "string") reject("lookupMime ext must be a string");
    return mime.lookup(ext) || false;
});
ipc.handle("edex:fs:getMimeCharset", (e, type) => {
    if (typeof type !== "string") reject("getMimeCharset type must be a string");
    return mime.charset(type) || false;
});

// Terminal xterm theme colors, computed in main because `color` is ESM-only
// (loaded via require(esm) above) and the renderer can no longer require() it. Faithful
// port of the validation + colorify logic from classes/terminal.class.js
// (see #483): string steps like "lighten(0.2)" are parsed into
// {func, arg}; "mix" gets the theme color as first argument; anything
// invalid (or no filter) falls back to grayscale + 0.3 mix with the theme
// color. Returns the 16 xterm palette entries as hex strings. Never throws
// on bad input: an unparseable themeColor falls back to white.
const TERMINAL_BASE_COLORS = {
    black: "#2e3436",
    red: "#cc0000",
    green: "#4e9a06",
    yellow: "#c4a000",
    blue: "#3465a4",
    magenta: "#75507b",
    cyan: "#06989a",
    white: "#d3d7cf",
    brightBlack: "#555753",
    brightRed: "#ef2929",
    brightGreen: "#8ae234",
    brightYellow: "#fce94f",
    brightBlue: "#729fcf",
    brightMagenta: "#ad7fa8",
    brightCyan: "#34e2e2",
    brightWhite: "#eeeeec",
};
function computeTerminalColors(colorFilter, themeColor) {
    if (typeof themeColor !== "string" || !/^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/.test(themeColor)) {
        reject("themeColor must be an rgb(r, g, b) string");
    }
    let doCustomFilter = false;
    let steps = [];
    if (Array.isArray(colorFilter) && colorFilter.length > 0) {
        const parsed = colorFilter.slice();
        doCustomFilter = parsed.every((step, i, a) => {
            if (typeof step !== "string") return false;
            const func = step.slice(0, step.indexOf("("));
            switch (func) {
                case "negate":
                case "grayscale":
                    a[i] = { func, arg: [] };
                    return true;
                case "lighten":
                case "darken":
                case "saturate":
                case "desaturate":
                case "whiten":
                case "blacken":
                case "fade":
                case "opaquer":
                case "rotate":
                case "mix":
                    break;
                default:
                    return false;
            }
            const arg = step.slice(step.indexOf("(") + 1, step.indexOf(")"));
            if (typeof Number(arg) === "number") {
                a[i] = { func, arg: [Number(arg)] };
                return true;
            }
            return false;
        });
        steps = parsed;
    }
    let colorify;
    if (doCustomFilter) {
        colorify = (base, target) => {
            let newColor = Color(base);
            target = Color(target);
            for (const step of steps) {
                if (step.func === "mix") {
                    newColor = newColor.mix(target, ...step.arg);
                } else {
                    newColor = newColor[step.func](...step.arg);
                }
            }
            return newColor.hex();
        };
    } else {
        colorify = (base, target) => Color(base).grayscale().mix(Color(target), 0.3).hex();
    }
    const out = {};
    for (const [key, base] of Object.entries(TERMINAL_BASE_COLORS)) {
        out[key] = colorify(base, themeColor);
    }
    return out;
}

var win, tty, extraTtys;
const settingsFile = path.join(electron.app.getPath("userData"), "settings.json");
const shortcutsFile = path.join(electron.app.getPath("userData"), "shortcuts.json");
const lastWindowStateFile = path.join(electron.app.getPath("userData"), "lastWindowState.json");
const themesDir = path.join(electron.app.getPath("userData"), "themes");
const innerThemesDir = path.join(__dirname, "assets/themes");
const kblayoutsDir = path.join(electron.app.getPath("userData"), "keyboards");
const innerKblayoutsDir = path.join(__dirname, "assets/kb_layouts");
const fontsDir = path.join(electron.app.getPath("userData"), "fonts");
const innerFontsDir = path.join(__dirname, "assets/fonts");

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
    fs.mkdirSync(electron.app.getPath("userData"));
    signale.info(`Created config dir at ${electron.app.getPath("userData")}`);
} catch (e) {
    signale.info(`Base config dir is ${electron.app.getPath("userData")}`);
}
// Create default settings file
if (!fs.existsSync(settingsFile)) {
    fs.writeFileSync(
        settingsFile,
        JSON.stringify(
            {
                shell: process.platform === "win32" ? "powershell.exe" : "bash",
                shellArgs: "",
                // Phase 8: start in the home directory, not the
                // config dir (upstream default). Existing installs
                // are migrated on load; see lib/migrateCwd.js.
                cwd: require("os").homedir(),
                keyboard: "en-US",
                theme: "tron",
                termFontSize: 15,
                audio: true,
                audioVolume: 1.0,
                disableFeedbackAudio: false,
                clockHours: 24,
                pingAddr: "1.1.1.1",
                port: 3000,
                nointro: false,
                nocursor: false,
                forceFullscreen: true,
                allowWindowed: false,
                excludeThreadsFromToplist: true,
                hideDotfiles: false,
                fsListView: false,
                experimentalGlobeFeatures: false,
                experimentalFeatures: false,
            },
            "",
            4
        )
    );
    signale.info(`Default settings written to ${settingsFile}`);
}
// Create default shortcuts file
if (!fs.existsSync(shortcutsFile)) {
    fs.writeFileSync(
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
    fs.writeFileSync(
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

// Copy default themes & keyboard layouts & fonts
signale.pending("Mirroring internal assets...");
try {
    fs.mkdirSync(themesDir);
} catch (e) {
    // Folder already exists
}
fs.readdirSync(innerThemesDir).forEach((e) => {
    fs.writeFileSync(path.join(themesDir, e), fs.readFileSync(path.join(innerThemesDir, e), { encoding: "utf-8" }));
});
try {
    fs.mkdirSync(kblayoutsDir);
} catch (e) {
    // Folder already exists
}
fs.readdirSync(innerKblayoutsDir).forEach((e) => {
    fs.writeFileSync(
        path.join(kblayoutsDir, e),
        fs.readFileSync(path.join(innerKblayoutsDir, e), { encoding: "utf-8" })
    );
});
try {
    fs.mkdirSync(fontsDir);
} catch (e) {
    // Folder already exists
}
fs.readdirSync(innerFontsDir).forEach((e) => {
    fs.writeFileSync(path.join(fontsDir, e), fs.readFileSync(path.join(innerFontsDir, e)));
});

// Version history logging
const versionHistoryPath = path.join(electron.app.getPath("userData"), "versions_log.json");
var versionHistory = fs.existsSync(versionHistoryPath) ? require(versionHistoryPath) : {};
var version = app.getVersion();
if (typeof versionHistory[version] === "undefined") {
    versionHistory[version] = {
        firstSeen: Date.now(),
        lastSeen: Date.now(),
    };
} else {
    versionHistory[version].lastSeen = Date.now();
}
fs.writeFileSync(versionHistoryPath, JSON.stringify(versionHistory, 0, 2), { encoding: "utf-8" });

function createWindow(settings) {
    signale.info("Creating window...");

    let display;
    if (!isNaN(settings.monitor)) {
        display = electron.screen.getAllDisplays()[settings.monitor] || electron.screen.getPrimaryDisplay();
    } else {
        display = electron.screen.getPrimaryDisplay();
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
            devTools: true,
            preload: path.join(__dirname, "preload.js"),
            // FLIP (Phase 5a): the renderer is sandboxed and talks to
            // main only through the preload bridge (window.edex).
            // nodeIntegration and @electron/remote are gone.
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            backgroundThrottling: false,
            webSecurity: true,
            nodeIntegrationInSubFrames: false,
            allowRunningInsecureContent: false,
            experimentalFeatures: settings.experimentalFeatures || false,
        },
    });

    win.loadURL(
        url.format({
            pathname: path.join(__dirname, "ui.html"),
            protocol: "file:",
            slashes: true,
        })
    );

    signale.complete("Frontend window created!");
    win.show();
    if (settings.allowWindowed && !require(lastWindowStateFile)["useFullscreen"]) {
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

app.whenReady().then(async () => {
    signale.pending(`Loading settings file...`);
    const settings = require(settingsFile);
    // Phase 8: one-time migration of the old config-dir cwd default
    // to the home directory. Runs before settings.shell is resolved
    // to an absolute path, so the write-back keeps the user's shell
    // name. A deliberately set cwd is never touched.
    if (migrateSettingsCwd(settings, electron.app.getPath("userData"), require("os").homedir())) {
        fs.writeFileSync(settingsFile, JSON.stringify(settings, "", 4));
        signale.info(`Migrated settings cwd from config dir to home directory: ${settings.cwd}`);
    }
    signale.pending(`Resolving shell path...`);
    settings.shell = await which(settings.shell).catch((e) => {
        throw e;
    });
    signale.info(`Shell found at ${settings.shell}`);
    signale.success(`Settings loaded!`);

    if (!require("fs").existsSync(settings.cwd)) throw new Error("Configured cwd path does not exist.");

    // See #366. shell-env 4 is ESM-only with named exports only
    // (no default export): `shellEnv`, not the 3.x default call.
    const { shellEnv } = await import("shell-env");
    const cleanEnv = await shellEnv(settings.shell).catch((e) => {
        throw e;
    });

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

    signale.pending(`Creating new terminal process on port ${settings.port || "3000"}`);
    tty = new Terminal({
        role: "server",
        shell: settings.shell,
        params: settings.shellArgs || "",
        cwd: settings.cwd,
        env: cleanEnv,
        port: settings.port || 3000,
    });
    signale.success(`Terminal back-end initialized!`);
    tty.onclosed = (code, signal) => {
        tty.ondisconnected = () => {};
        signale.complete("Terminal exited", code, signal);
        app.quit();
    };
    tty.onopened = () => {
        signale.success("Connected to frontend!");
        signale.timeEnd("Startup");
    };
    tty.onresized = (cols, rows) => {
        signale.info("Resized TTY to ", cols, rows);
    };
    tty.ondisconnected = () => {
        signale.error("Lost connection to frontend");
        signale.watch("Waiting for frontend connection...");
    };

    // Support for multithreaded systeminformation calls
    signale.pending("Starting multithreaded calls controller...");
    require("./_multithread.js");

    createWindow(settings);

    // Support for more terminals, used for creating tabs (currently limited to 4 extra terms)
    extraTtys = {};
    let basePort = settings.port || 3000;
    basePort = Number(basePort) + 2;

    for (let i = 0; i < 4; i++) {
        extraTtys[basePort + i] = null;
    }

    ipc.handle("edex:terminal:spawn", async () => {
        let port = null;
        Object.keys(extraTtys).forEach((key) => {
            if (extraTtys[key] === null && port === null) {
                extraTtys[key] = {};
                port = key;
            }
        });

        if (port === null) {
            signale.error("TTY spawn denied (Reason: exceeded max TTYs number)");
            return { ok: false, error: "max number of ttys reached" };
        } else {
            signale.pending(`Creating new TTY process on port ${port}`);
            let term = new Terminal({
                role: "server",
                shell: settings.shell,
                params: settings.shellArgs || "",
                cwd: tty.tty._cwd || settings.cwd,
                env: cleanEnv,
                port: port,
            });
            signale.success(`New terminal back-end initialized at ${port}`);
            term.onclosed = (code, signal) => {
                term.ondisconnected = () => {};
                term.wss.close();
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
                term.wss.close();
                extraTtys[term.port] = null;
                term = null;
            };

            extraTtys[port] = term;
            return { ok: true, port: Number(port) };
        }
    });

    // Backend support for theme and keyboard hotswitch (bridge: settings
    // namespace; the old ipc.on/send channels are gone with the flip).
    let themeOverride = null;
    let kbOverride = null;
    ipc.handle("edex:settings:getThemeOverride", () => themeOverride);
    ipc.handle("edex:settings:getKbOverride", () => kbOverride);
    ipc.handle("edex:settings:setThemeOverride", (e, name) => {
        if (name !== null) requireName(name, "theme override name");
        themeOverride = name;
        return true;
    });
    ipc.handle("edex:settings:setKbOverride", (e, name) => {
        if (name !== null) requireName(name, "keyboard override name");
        kbOverride = name;
        return true;
    });
});

app.on("web-contents-created", (e, contents) => {
    // Prevent creating more than one window
    contents.setWindowOpenHandler(({ url }) => {
        shell.openExternal(url);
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
    tty.close();
    Object.keys(extraTtys).forEach((key) => {
        if (extraTtys[key] !== null) {
            extraTtys[key].close();
        }
    });
    signale.complete("Shutting down...");
});
