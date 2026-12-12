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
window._escapeHtml = (text) => {
    const map = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
    };
    return String(text).replace(/[&<>"']/g, (m) => {
        return map[m];
    });
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._encodePathURI = (uri) => {
    // Encode per path segment so quotes, #, ? and spaces in a file
    // name cannot break out of the src attribute or change the URL.
    return String(uri)
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._purifyCSS = (str) => {
    if (typeof str === "undefined") return "";
    if (typeof str !== "string") {
        str = str.toString();
    }
    // Theme CSS is a user-installed customization feature, but it must
    // not break out of the <style> element or pull remote resources.
    return str
        .replace(/<\/?style/gi, "")
        .replace(/@import[^;]+;/gi, "")
        .replace(/url\s*\([^)]*\)/gi, "")
        .replace(/expression\s*\([^)]*\)/gi, "")
        .replace(/javascript\s*:/gi, "");
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._safeCssColor = (value, fallback) => {
    if (typeof value !== "string") return fallback;
    const trimmed = value.trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
    if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/.test(trimmed)) {
        return trimmed;
    }
    if (/^[a-zA-Z]{1,32}$/.test(trimmed)) return trimmed;
    return fallback;
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._safeFontName = (value, fallback) => {
    return typeof value === "string" && /^[A-Za-z0-9 _-]{1,64}$/.test(value) ? value : fallback;
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._safeRgbComponent = (value, fallback) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= 255 ? n : fallback;
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._delay = (ms) => {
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
                window.edex.app.bootTiming("first-contentful-paint", entry.startTime);
            }
        }
    }).observe({ type: "paint", buffered: true });
} catch {
    // Paint timing is diagnostics only; never block boot on it.
}

// Initiate basic error handling
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.onerror = (msg, path, line, col, error) => {
    const bootScreen = document.getElementById("boot_screen");
    if (!bootScreen) return;
    bootScreen.append(document.createTextNode(`${error} :  ${msg}`), document.createElement("br"));
    bootScreen.append(document.createTextNode(`==> at ${path}  ${line}:${col}`));
};

// Bridge bootstrap: config, paths and app info come from main
// via window.edex (preload); nothing in this file requires Node anymore.
// window.settings / window.shortcuts / window.lastWindowState are plain
// in-memory copies, loaded here and persisted via the bridge.
let edexPaths = null;
let edexAppInfo = null;

async function boot() {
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
        console.warn(`Theme "${window.settings.theme}" failed to load (${err.message}); using "tron".`);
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
    window.audioManager = new AudioManager();

    // See #223
    window.edex.app.focus();

    // Pre-create the (invisible) main shell + terminal now so the
    // socket connects during the boot log / title animation
    // instead of after it. initUI reuses this shell.
    prepareEarlyTerminal();

    // Panel classes parse in parallel with the intro/fonts;
    // initUI awaits them before first use.
    loadPanelClasses();

    if (window.settings.nointro || window.settings.nointroOverride) {
        initGraphicalErrorHandling();
        initSystemInformationProxy();
        document.getElementById("boot_screen").remove();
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
function reportBootFailure(err) {
    console.error(err);
    let bootScreen = document.getElementById("boot_screen");
    if (!bootScreen) {
        bootScreen = document.createElement("section");
        bootScreen.id = "boot_screen";
        document.body.appendChild(bootScreen);
    }
    bootScreen.append(
        document.createTextNode(`eDEX-UI failed to start: ${err && err.message ? err.message : err}`),
        document.createElement("br"),
        document.createTextNode("Check settings.json / theme / keyboard layout files, then reload.")
    );
}
boot().catch(reportBootFailure);

// Load UI theme
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window._loadTheme = async (theme) => {
    if (document.querySelector("style.theming")) {
        document.querySelector("style.theming").remove();
    }

    // Theme files live in userData and are user-installed, but every
    // value interpolated into CSS/DOM is schema-validated anyway
    // Rgb components are integers 0-255, font names and
    // colors match strict patterns, and injectCSS cannot break out
    // of the style element or load remote resources (_purifyCSS).
    theme.colors = theme.colors || {};
    theme.cssvars = theme.cssvars || {};
    theme.terminal = theme.terminal || {};
    theme.globe = theme.globe || {};
    const r = window._safeRgbComponent(theme.colors.r, 170);
    const g = window._safeRgbComponent(theme.colors.g, 207);
    const b = window._safeRgbComponent(theme.colors.b, 209);
    const fontMain = window._safeFontName(theme.cssvars.font_main, "United Sans Medium");
    const fontMainLight = window._safeFontName(theme.cssvars.font_main_light, "United Sans Light");
    const fontMono = window._safeFontName(theme.terminal.fontFamily, "Fira Mono");
    // Overwrite every theme color with its validated form (Phase
    // 12a): classes interpolate theme.colors.light_black into SVG
    // fill attributes via innerHTML, so the raw theme value must
    // never survive load. Trust boundary: themes are user-installed
    // customization (injectCSS is purified, colors/fonts validated
    // here) — only install themes you trust, see README.
    const colorFallbacks = { black: "#000000", light_black: "#05080d", grey: "#262828", red: "red", yellow: "yellow" };
    for (const key of Object.keys(theme.colors)) {
        if (typeof theme.colors[key] === "string") {
            theme.colors[key] = window._safeCssColor(theme.colors[key], colorFallbacks[key]);
        }
    }
    for (const key of Object.keys(theme.globe)) {
        if (typeof theme.globe[key] === "string") {
            theme.globe[key] = window._safeCssColor(theme.globe[key], undefined);
        }
    }
    theme.cssvars.font_main = fontMain;
    theme.cssvars.font_main_light = fontMainLight;
    theme.terminal.fontFamily = fontMono;

    // Load fonts (file:// URLs from the fonts dir; backslashes become
    // forward slashes exactly as the old path.join(...).replace() did).
    const fontUrl = (name) =>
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
        --color_black: ${window._safeCssColor(theme.colors.black, "#000000")};
        --color_light_black: ${window._safeCssColor(theme.colors.light_black, "#05080d")};
        --color_grey: ${window._safeCssColor(theme.colors.grey, "#262828")};

        /* Used for error and warning modals */
        --color_red: ${window._safeCssColor(theme.colors.red, "red")};
        --color_yellow: ${window._safeCssColor(theme.colors.yellow, "yellow")};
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
    window.theme = theme;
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
        window.termColors = await window.edex.terminal.computeColors(
            theme.terminal.colorFilter,
            `rgb(${r}, ${g}, ${b})`
        );
    } catch {
        // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
        window.termColors = undefined;
    }
};

function initGraphicalErrorHandling() {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.edexErrorsModals = [];
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.onerror = (msg, path, line, col, error) => {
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
// for frontend connection..." and zero console output — observed in
// ~half of VM launches (bootprobe 2026-12-12: appInfo/paths/settings/
// audio all set, boot_screen removed, main_shell never created).
// Upstream bug, not a regression; the fix is a one-liner
// because FontFaceSet.ready already is the promise this wanted.
function waitForFonts() {
    return document.fonts.ready;
}

// A proxy function used to add multithreading to systeminformation calls - see backend process manager @ _multithread.js
const SI_FALLBACKS = {
    processes: () => ({ list: [], all: 0, running: 0, blocked: 0, sleeping: 0, unknown: 0 }),
    processesTop: () => ({ list: [], all: 0 }),
    processesAggTop: () => ({ list: [], all: 0 }),
    processesCount: () => ({ all: 0 }),
    mem: () => ({ total: 0, free: 0, used: 0, active: 0, available: 0, swapused: 0, swaptotal: 0 }),
    networkInterfaces: () => [{ iface: "", operstate: "down", internal: true, ip4: "", mac: "" }],
    blockDevices: () => [],
    networkConnections: () => [],
    battery: () => ({}),
    cpu: () => ({ manufacturer: "", brand: "", cores: 0, physicalCores: 0, speed: 0 }),
    currentLoad: () => ({ currentLoad: 0, cpus: [] }),
    cpuTemperature: () => ({}),
    cpuCurrentSpeed: () => ({}),
    networkStats: () => [{}],
    system: () => ({ manufacturer: "", model: "", version: "" }),
    chassis: () => ({ type: "", manufacturer: "", model: "" }),
};
// Renderer-side dedupe: duplicate panel polls within the TTL share
// one IPC invoke (main caches too, but the invoke itself costs).
// cpu TTL is bounded at 1h like main's cache, not Infinity.
const SI_PROXY_TTL_MS = {
    processes: 1500,
    processesTop: 1500,
    processesAggTop: 1500,
    processesCount: 4000,
    battery: 14000,
    cpu: 3600000,
};
function initSystemInformationProxy() {
    const proxyCache = new Map();
    // Aggregated polling: main pushes changed values
    // on a schedule while visible; panel polls answer from here
    // with no IPC invoke. A pushed value expires after
    // max(3x its interval, 45s) — main heartbeats unchanged values
    // every 30s, so expiry means the poller is actually gone and
    // the invoke fallback below takes over.
    const pushedValues = new Map();
    let pushedIface = null;
    window.edex.sysinfo.onUpdate((updates) => {
        for (const [key, update] of Object.entries(updates)) {
            pushedValues.set(key, {
                value: update.value,
                expires: Date.now() + Math.max(update.intervalMs * 3, 45000),
            });
        }
    });
    window.edex.sysinfo.subscribe();
    window.edex.sysinfo.setActive(!document.hidden);
    document.addEventListener("visibilitychange", () => {
        window.edex.sysinfo.setActive(!document.hidden);
    });
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.si = new Proxy(
        {},
        {
            apply: () => {
                throw new Error("Cannot use sysinfo proxy directly as a function");
            },
            set: () => {
                throw new Error("Cannot set a property on the sysinfo proxy");
            },
            get: (target, prop) => {
                // Not thenable, no symbol traps: awaiting
                // window.si or inspecting it must not invoke a fake
                // sysinfo method named "then"/Symbol.*.
                if (prop === "then" || typeof prop === "symbol") return undefined;
                return function (...args) {
                    // Trailing-callback compatibility: the callback is NOT
                    // sent over the bridge (functions cannot be cloned);
                    // it runs with the result after the invoke resolves.
                    const callback = typeof args[args.length - 1] === "function" ? args[args.length - 1] : null;
                    const callArgs = callback ? args.slice(0, -1) : args;
                    // Pushed value first: no invoke.
                    // networkStats is keyed by interface; a new
                    // iface is reported to main and this call falls
                    // through to invoke while the poller catches up.
                    if (prop === "networkStats" && typeof callArgs[0] === "string" && callArgs[0] !== pushedIface) {
                        pushedIface = callArgs[0];
                        window.edex.sysinfo.setIface(pushedIface);
                    }
                    const pushedKey = prop === "networkStats" ? `networkStats:${callArgs[0]}` : String(prop);
                    const pushed = pushedValues.get(pushedKey);
                    if (pushed && pushed.expires > Date.now()) {
                        if (callback) callback(pushed.value);
                        return Promise.resolve(pushed.value);
                    }
                    const ttl = SI_PROXY_TTL_MS[prop];
                    const cacheKey = ttl ? `${String(prop)}:${JSON.stringify(callArgs)}` : null;
                    if (cacheKey) {
                        const hit = proxyCache.get(cacheKey);
                        if (hit && hit.expires > Date.now()) {
                            return hit.promise.then((res) => {
                                if (callback) callback(res);
                                return res;
                            });
                        }
                    }
                    const promise = window.edex.sysinfo
                        .call(prop, ...callArgs)
                        .then((res) => {
                            if (callback) callback(res);
                            return res;
                        })
                        .catch((err) => {
                            // Worker timeout/exit rejects: panels must keep
                            // polling with a shape-safe fallback
                            // instead of freezing on an unhandled
                            // rejection.
                            console.warn(`sysinfo ${String(prop)} failed:`, err.message);
                            const fallback = SI_FALLBACKS[prop];
                            return typeof fallback === "function" ? fallback() : {};
                        });
                    if (cacheKey) proxyCache.set(cacheKey, { expires: Date.now() + ttl, promise });
                    return promise;
                };
            },
        }
    );
}

let i = 0;

// Startup boot log
let bootLogLines = null;
async function displayLine() {
    const bootScreen = document.getElementById("boot_screen");
    // Fetched once (the old code re-read the file on every line).
    if (bootLogLines === null) bootLogLines = await window.edex.assets.getBootLog();
    const log = bootLogLines;

    function isArchUser() {
        return edexAppInfo.isArch;
    }

    if (typeof log[i] === "undefined") {
        setTimeout(() => displayTitleScreen().catch(reportBootFailure), 300);
        return;
    }

    if (log[i] === "Boot Complete") {
        window.audioManager.granted.play();
    } else {
        window.audioManager.stdout.play();
    }
    bootScreen.append(document.createTextNode(log[i]), document.createElement("br"));
    i++;

    switch (true) {
        case i === 2:
            bootScreen.append(
                document.createTextNode(
                    `eDEX-UI Kernel version ${edexAppInfo.version} boot at ${Date().toString()}; root:xnu-1699.22.73~1/RELEASE_X86_64`
                )
            );
        // falls through
        case i === 4:
            setTimeout(() => displayLine().catch(reportBootFailure), 500);
            break;
        case i > 4 && i < 25:
            setTimeout(() => displayLine().catch(reportBootFailure), 30);
            break;
        case i === 25:
            setTimeout(() => displayLine().catch(reportBootFailure), 400);
            break;
        case i === 42:
            setTimeout(() => displayLine().catch(reportBootFailure), 300);
            break;
        case i > 42 && i < 82:
            setTimeout(() => displayLine().catch(reportBootFailure), 25);
            break;
        case i === 83:
            if (isArchUser())
                bootScreen.append(document.createTextNode("btw i use arch"), document.createElement("br"));
            setTimeout(() => displayLine().catch(reportBootFailure), 25);
            break;
        case i >= log.length - 2 && i < log.length:
            setTimeout(() => displayLine().catch(reportBootFailure), 300);
            break;
        default:
            setTimeout(() => displayLine().catch(reportBootFailure), Math.pow(1 - i / 1000, 3) * 25);
    }
}

// Show "logo" and background grid
async function displayTitleScreen() {
    let bootScreen = document.getElementById("boot_screen");
    if (bootScreen === null) {
        bootScreen = document.createElement("section");
        bootScreen.setAttribute("id", "boot_screen");
        bootScreen.setAttribute("style", "z-index: 9999999");
        document.body.appendChild(bootScreen);
    }
    bootScreen.innerHTML = "";
    window.audioManager.theme.play();

    await _delay(400);

    document.body.setAttribute("class", "");
    bootScreen.setAttribute("class", "center");
    bootScreen.innerHTML = "<h1>eDEX-UI</h1>";
    const title = document.querySelector("section > h1");

    await _delay(200);

    document.body.setAttribute("class", "solidBackground");

    await _delay(100);

    title.setAttribute(
        "style",
        `background-color: rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});border-bottom: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`
    );

    await _delay(300);

    title.setAttribute("style", `border: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`);

    await _delay(100);

    title.setAttribute("style", "");
    title.setAttribute("class", "glitch");

    await _delay(500);

    document.body.setAttribute("class", "");
    title.setAttribute("class", "");
    title.setAttribute("style", `border: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`);

    await _delay(1000);
    if (window.mods) {
        bootScreen.remove();
        return true;
    }
    initGraphicalErrorHandling();
    initSystemInformationProxy();
    waitForFonts()
        .then(() => {
            bootScreen.remove();
            return initUI();
        })
        .catch(reportBootFailure);
}

// Returns the user's desired display name
async function getDisplayName() {
    let user = window.settings.username || null;
    if (user) return user;

    try {
        user = await window.edex.assets.getDisplayName();
    } catch {
        /* Best-effort: keep going without a username. */
    }

    return user;
}

// Panel/keyboard/filesystem classes + settings editor load lazily
// ~186KB of classic scripts used to block first paint
// in ui.html, but nothing needs them until initUI (keyboard, then
// panels). boot() starts the parallel load so it overlaps the
// intro/boot log/fonts; initUI awaits it before Keyboard.create.
// No parse-time cross-dependencies between the files (each only
// declares its class), so completion order does not matter.
const PANEL_CLASS_SCRIPTS = [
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
];
let panelClassesPromise = null;
function loadPanelClasses() {
    if (!panelClassesPromise) {
        panelClassesPromise = Promise.all(PANEL_CLASS_SCRIPTS.map((src) => loadScriptOnce(src)));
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
        console.warn(`Settings editor unavailable: panel classes failed to load (${err.message})`);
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
function prepareEarlyTerminal() {
    if (document.getElementById("main_shell")) return;
    document.body.insertAdjacentHTML(
        "beforeend",
        `<section id="main_shell" style="height:0%;width:0%;opacity:0;margin-bottom:30vh;" data-augmented-ui="bl-clip tr-clip border">
        <h3 class="title" style="opacity:0;"><p>TERMINAL</p><p>MAIN SHELL</p></h3>
        <h1 id="main_shell_greeting"></h1>
    </section>`
    );
    createMainTerminal();
}

function createMainTerminal() {
    if (window.term && window.term[0]) return;
    const shellContainer = document.getElementById("main_shell");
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
    document.getElementById("main_shell_tabs").addEventListener("click", (e) => {
        const tab = e.target.closest("[data-shell-tab]");
        if (tab) window.focusShellTab(Number(tab.dataset.shellTab));
    });
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.term = {
        0: new Terminal({
            role: "client",
            parentId: "terminal0",
            port: edexAppInfo.terminalPort || window.settings.port || 3000,
            // Main may still be starting, or may move the terminal
            // to the next port on a bind conflict; the client
            // retries and re-reads the actual port (see
            // terminal.class.js).
            retryConnect: true,
        }),
    };
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.currentTerm = 0;
    window.term[0].onprocesschange = (p) => {
        const label = document.createElement("p");
        label.textContent = `MAIN - ${p}`;
        document.getElementById("shell_tab0").replaceChildren(label);
    };
    window.term[0].term.writeln(
        "\x1b[1m" + `Welcome to eDEX-UI v${edexAppInfo.version} - Electron v${edexAppInfo.electronVersion}` + "\x1b[0m"
    );
}

// Create the UI's html structure and initialize the terminal client and the keyboard
async function initUI() {
    prepareEarlyTerminal();
    const shell = document.getElementById("main_shell");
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

    // Create + connect the terminal NOW, in parallel with the
    // intro animation delays below: the shell is invisible
    // (height/opacity 0) until the animation reveals it, so
    // appearance is unchanged but the socket/shell are ready
    // seconds earlier instead of after ~3.2s of serial delays.
    createMainTerminal();

    await _delay(10);

    window.audioManager.expand.play();
    document.getElementById("main_shell").setAttribute("style", "height:0%;margin-bottom:30vh;");

    await _delay(500);

    document.getElementById("main_shell").setAttribute("style", "margin-bottom: 30vh;");
    document.querySelector("#main_shell > h3.title").setAttribute("style", "");

    await _delay(700);

    document.getElementById("main_shell").setAttribute("style", "opacity: 0;");
    document.body.insertAdjacentHTML(
        "beforeend",
        `
    <section id="filesystem" style="width: 0px;" class="${window.settings.hideDotfiles ? "hideDotfiles" : ""} ${window.settings.fsListView ? "list-view" : ""}">
    </section>
    <section id="keyboard" style="opacity:0;">
    </section>`
    );
    // First use of the lazily loaded classes; the load
    // started in boot(), so this normally resolves immediately. A
    // load failure throws into reportBootFailure via initUI's
    // caller instead of hanging on the boot screen.
    await loadPanelClasses();
    try {
        // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
        window.keyboard = await Keyboard.create({
            layout: settings.keyboard,
            container: "keyboard",
        });
    } catch (err) {
        console.warn(`Keyboard layout "${settings.keyboard}" failed to load (${err.message}); using "en-US".`);
        settings.keyboard = "en-US";
        // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
        window.keyboard = await Keyboard.create({ layout: "en-US", container: "keyboard" });
    }

    await _delay(10);

    document.getElementById("main_shell").setAttribute("style", "");

    await _delay(270);

    const greeter = document.getElementById("main_shell_greeting");

    getDisplayName().then((user) => {
        greeter.append(document.createTextNode(user ? "Welcome back, " : "Welcome back"));
        if (user) {
            const em = document.createElement("em");
            em.textContent = user;
            greeter.appendChild(em);
        }
    });

    greeter.setAttribute("style", "opacity: 1;");

    document.getElementById("filesystem").setAttribute("style", "");
    document.getElementById("keyboard").setAttribute("style", "");
    document.getElementById("keyboard").setAttribute("class", "animation_state_1");
    window.audioManager.keyboard.play();

    await _delay(100);

    document.getElementById("keyboard").setAttribute("class", "animation_state_1 animation_state_2");

    await _delay(1000);

    greeter.setAttribute("style", "opacity: 0;");

    await _delay(100);

    document.getElementById("keyboard").setAttribute("class", "");

    await _delay(400);

    greeter.remove();

    // Initialize modules
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.mods = {};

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
    let i = 0;
    const left = document.querySelectorAll("#mod_column_left > div");
    const right = document.querySelectorAll("#mod_column_right > div");
    const x = setInterval(() => {
        if (!left[i] && !right[i]) {
            clearInterval(x);
        } else {
            window.audioManager.panels.play();
            if (left[i]) {
                left[i].setAttribute("style", "animation-play-state: running;");
            }
            if (right[i]) {
                right[i].setAttribute("style", "animation-play-state: running;");
            }
            i++;
        }
    }, 500);

    await _delay(100);

    // Terminal was created at initUI start; now that the shell is
    // at final size, fit it and take focus (same end state as
    // creating it here, without the serial wait).
    window.term[0].fit();
    window.term[0].term.focus();
    // The honest user-facing milestone: "terminal
    // usable" in the main log is the socket connect while the shell
    // was still invisible, seconds before this reveal + focus.
    window.edex.app.bootTiming("terminal visible + focused", performance.now());
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.onmouseup = () => {
        if (window.keyboard && window.keyboard.linkedToTerm) window.term[window.currentTerm].term.focus();
    };

    await _delay(100);

    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.fsDisp = new FilesystemDisplay({
        parentId: "filesystem",
    });

    await _delay(200);

    document.getElementById("filesystem").setAttribute("style", "opacity: 1;");

    // Sync fsDisp with the terminal cwd (early terminal creation
    // may have reported it before fsDisp existed; also covers
    // hot reload).
    window.term[window.currentTerm].resendCWD();

    await _delay(200);

    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.updateCheck = new UpdateChecker();
}

// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.themeChanger = async (theme) => {
    await window.edex.settings.setThemeOverride(theme);
    setTimeout(() => {
        window.location.reload();
    }, 100);
};

// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.remakeKeyboard = async (layout) => {
    document.getElementById("keyboard").innerHTML = "";
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.keyboard = await Keyboard.create({
        layout: layout || settings.keyboard,
        container: "keyboard",
    });
    await window.edex.settings.setKbOverride(layout);
};

// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.focusShellTab = async (number) => {
    window.audioManager.folder.play();

    if (number !== window.currentTerm && window.term[number]) {
        // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
        window.currentTerm = number;

        document.querySelectorAll(`ul#main_shell_tabs > li:not(:nth-child(${number + 1}))`).forEach((e) => {
            e.setAttribute("class", "");
        });
        document.getElementById("shell_tab" + number).setAttribute("class", "active");

        document.querySelectorAll(`div#main_shell_innercontainer > pre:not(:nth-child(${number + 1}))`).forEach((e) => {
            e.setAttribute("class", "");
        });
        document.getElementById("terminal" + number).setAttribute("class", "active");

        window.term[number].fit();
        window.term[number].term.focus();
        window.term[number].resendCWD();

        window.fsDisp.followTab();
    } else if (number > 0 && number <= 4 && window.term[number] !== null && typeof window.term[number] !== "object") {
        window.term[number] = null;

        document.getElementById("shell_tab" + number).innerHTML = "<p>LOADING...</p>";
        let res;
        try {
            res = await window.edex.terminal.spawn();
        } catch (err) {
            res = { ok: false, error: err.message };
        }
        if (!res.ok) {
            console.warn(`Extra terminal spawn failed: ${res.error || "unknown error"}`);
            document.getElementById("shell_tab" + number).innerHTML = "<p>ERROR</p>";
            delete window.term[number]; // allow retry on next click
        } else {
            const port = res.port;

            window.term[number] = new Terminal({
                role: "client",
                parentId: "terminal" + number,
                port,
            });

            const extraTerm = window.term[number];
            extraTerm.onclose = () => {
                // Double-fire / stale-tab guard: only the terminal
                // still registered for this tab tears it down, once.
                if (window.term[number] !== extraTerm) return;
                delete window.term[number];
                delete extraTerm.onprocesschange;
                document.getElementById("shell_tab" + number).innerHTML = "<p>EMPTY</p>";
                document.getElementById("terminal" + number).innerHTML = "";
                extraTerm.term.dispose();
                // Only a visible tab's disconnect moves focus; a
                // background tab dying must not yank the user away
                // from the tab they are looking at.
                if (window.currentTerm === number) window.useAppShortcut("PREVIOUS_TAB");
            };

            window.term[number].onprocesschange = (p) => {
                const label = document.createElement("p");
                label.textContent = `#${number + 1} - ${p}`;
                document.getElementById("shell_tab" + number).replaceChildren(label);
            };

            document.getElementById("shell_tab" + number).innerHTML = `<p>::${port}</p>`;
            setTimeout(() => {
                window.focusShellTab(number);
            }, 500);
        }
    }
};

// Settings editor
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.toggleFullScreen = async () => {
    const useFullscreen = await window.edex.window.toggleFullscreen();

    //Update settings
    window.lastWindowState["useFullscreen"] = useFullscreen;
};

// Display available keyboard shortcuts and custom shortcuts helper
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.openShortcutsHelp = () => {
    if (document.getElementById("settingsEditor")) return;

    const shortcutsDefinition = {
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
            window.term[window.currentTerm].term.focus();
        }
    );

    const wrap1 = document.getElementById("shortcutsHelpAccordeon1");
    const wrap2 = document.getElementById("shortcutsHelpAccordeon2");

    wrap1.addEventListener("toggle", () => {
        wrap2.open = !wrap1.open;
    });

    wrap2.addEventListener("toggle", () => {
        wrap1.open = !wrap2.open;
    });
};

// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.useAppShortcut = async (action) => {
    switch (action) {
        case "COPY":
            window.term[window.currentTerm].clipboard.copy();
            return true;
        case "PASTE":
            window.term[window.currentTerm].clipboard.paste();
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
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.registerKeyboardShortcuts = async () => {
    const { registered, failed } = await window.edex.shortcuts.registerAll(window.shortcuts);
    if (failed.length > 0) {
        console.warn(`Failed to register shortcuts: ${failed.join(", ")}`);
    }
    return registered;
};

// Trigger dispatch: app actions go through the existing useAppShortcut
// switch; shell commands are written into the active terminal by the
// renderer, exactly as before (main never executes them).
window.edex.shortcuts.onTrigger((shortcut) => {
    if (shortcut.type === "app") {
        window.useAppShortcut(shortcut.action);
    } else if (shortcut.type === "shell") {
        const fn = shortcut.linebreak ? "writelr" : "write";
        window.term[window.currentTerm][fn](shortcut.action);
    } else {
        console.warn(`${shortcut.trigger} has unknown type`);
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
        if (typeof window.term[window.currentTerm] !== "undefined") {
            window.term[window.currentTerm].fit();
        }
    }
};

// See #413
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.resizeTimeout = null;
window.edex.window.onResize(() => {
    if (settings.keepGeometry === false) return;
    clearTimeout(window.resizeTimeout);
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
            await window.edex.window.setSize(size[0], parseInt((size[0] * 9) / 16));
        } else {
            await window.edex.window.setSize(size[1], parseInt((size[1] * 9) / 16));
        }
    }, 100);
});

window.edex.window.onLeaveFullscreen(() => {
    window.edex.window.setSize(960, 540);
});
