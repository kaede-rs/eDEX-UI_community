// Disable eval()
// (Upstream also assigned global.eval, but the sandboxed renderer has
// no Node `global` — that assignment threw ReferenceError at load and
// killed this whole file before boot() ran. window.eval is the only
// eval in this context.)
window.eval = function () {
    throw new Error("eval() is disabled for security reasons.");
};
// Security helper :)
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
window._encodePathURI = (uri) => {
    // Encode per path segment so quotes, #, ? and spaces in a file
    // name cannot break out of the src attribute or change the URL.
    return String(uri)
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
};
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
window._safeFontName = (value, fallback) => {
    return typeof value === "string" && /^[A-Za-z0-9 _-]{1,64}$/.test(value) ? value : fallback;
};
window._safeRgbComponent = (value, fallback) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= 255 ? n : fallback;
};
window._delay = (ms) => {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
};

// Initiate basic error handling
window.onerror = (msg, path, line, col, error) => {
    const bootScreen = document.getElementById("boot_screen");
    if (!bootScreen) return;
    bootScreen.append(document.createTextNode(`${error} :  ${msg}`), document.createElement("br"));
    bootScreen.append(document.createTextNode(`==> at ${path}  ${line}:${col}`));
};

// Bridge bootstrap (Phase 5a): config, paths and app info come from main
// via window.edex (preload); nothing in this file requires Node anymore.
// window.settings / window.shortcuts / window.lastWindowState are plain
// in-memory copies, loaded here and persisted via the bridge.
let edexPaths = null;
let edexAppInfo = null;
let settingsFile = null;
let shortcutsFile = null;

async function boot() {
    // Phase 10b: batch the independent boot IPC calls.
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
    window.edexAppInfo = edexAppInfo;
    window.edexPaths = edexPaths;
    settingsFile = `${edexPaths.userData}/settings.json`;
    shortcutsFile = `${edexPaths.userData}/shortcuts.json`;

    // Load config
    window.settings = settings;
    window.shortcuts = shortcuts;
    window.lastWindowState = lastWindowState;

    // Load CLI parameters
    window.settings.nointroOverride = edexAppInfo.argv.nointro;
    window.settings.nocursorOverride = edexAppInfo.argv.nocursor;

    // Retrieve theme override (hotswitch)
    if (themeOverride !== null) {
        window.settings.theme = themeOverride;
        window.settings.nointroOverride = true;
    }
    await window._loadTheme(await window.edex.assets.getTheme(window.settings.theme));

    // Same for keyboard override/hotswitch
    if (kbOverride !== null) {
        window.settings.keyboard = kbOverride;
        window.settings.nointroOverride = true;
    }

    // Register global shortcuts (main owns registration now).
    window.registerKeyboardShortcuts();

    // Init audio
    window.audioManager = new AudioManager();

    // See #223
    window.edex.app.focus();

    if (window.settings.nointro || window.settings.nointroOverride) {
        initGraphicalErrorHandling();
        initSystemInformationProxy();
        document.getElementById("boot_screen").remove();
        document.body.setAttribute("class", "");
        waitForFonts().then(initUI);
    } else {
        displayLine();
    }
}
boot();

// Load UI theme
window._loadTheme = async (theme) => {
    if (document.querySelector("style.theming")) {
        document.querySelector("style.theming").remove();
    }

    // Theme files live in userData and are user-installed, but every
    // value interpolated into CSS/DOM is schema-validated anyway
    // (Phase 10a): rgb components are integers 0-255, font names and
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
        window.termColors = await window.edex.terminal.computeColors(
            theme.terminal.colorFilter,
            `rgb(${r}, ${g}, ${b})`
        );
    } catch {
        window.termColors = undefined;
    }
};

function initGraphicalErrorHandling() {
    window.edexErrorsModals = [];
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
// Upstream bug, not a Phase 6 regression; the fix is a one-liner
// because FontFaceSet.ready already is the promise this wanted.
function waitForFonts() {
    return document.fonts.ready;
}

// A proxy function used to add multithreading to systeminformation calls - see backend process manager @ _multithread.js
function initSystemInformationProxy() {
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
                return function (...args) {
                    // Trailing-callback compatibility: the callback is NOT
                    // sent over the bridge (functions cannot be cloned);
                    // it runs with the result after the invoke resolves.
                    const callback = typeof args[args.length - 1] === "function" ? args[args.length - 1] : null;
                    const callArgs = callback ? args.slice(0, -1) : args;
                    return window.edex.sysinfo.call(prop, ...callArgs).then((res) => {
                        if (callback) callback(res);
                        return res;
                    });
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
        setTimeout(displayTitleScreen, 300);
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
            setTimeout(displayLine, 500);
            break;
        case i > 4 && i < 25:
            setTimeout(displayLine, 30);
            break;
        case i === 25:
            setTimeout(displayLine, 400);
            break;
        case i === 42:
            setTimeout(displayLine, 300);
            break;
        case i > 42 && i < 82:
            setTimeout(displayLine, 25);
            break;
        case i === 83:
            if (isArchUser())
                bootScreen.append(document.createTextNode("btw i use arch"), document.createElement("br"));
            setTimeout(displayLine, 25);
            break;
        case i >= log.length - 2 && i < log.length:
            setTimeout(displayLine, 300);
            break;
        default:
            setTimeout(displayLine, Math.pow(1 - i / 1000, 3) * 25);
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
    if (window.term) {
        bootScreen.remove();
        return true;
    }
    initGraphicalErrorHandling();
    initSystemInformationProxy();
    waitForFonts().then(() => {
        bootScreen.remove();
        initUI();
    });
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

// Create the UI's html structure and initialize the terminal client and the keyboard
async function initUI() {
    document.body.innerHTML += `<section class="mod_column" id="mod_column_left">
        <h3 class="title"><p>PANEL</p><p>SYSTEM</p></h3>
    </section>
    <section id="main_shell" style="height:0%;width:0%;opacity:0;margin-bottom:30vh;" data-augmented-ui="bl-clip tr-clip border">
        <h3 class="title" style="opacity:0;"><p>TERMINAL</p><p>MAIN SHELL</p></h3>
        <h1 id="main_shell_greeting"></h1>
    </section>
    <section class="mod_column" id="mod_column_right">
        <h3 class="title"><p>PANEL</p><p>NETWORK</p></h3>
    </section>`;

    await _delay(10);

    window.audioManager.expand.play();
    document.getElementById("main_shell").setAttribute("style", "height:0%;margin-bottom:30vh;");

    await _delay(500);

    document.getElementById("main_shell").setAttribute("style", "margin-bottom: 30vh;");
    document.querySelector("#main_shell > h3.title").setAttribute("style", "");

    await _delay(700);

    document.getElementById("main_shell").setAttribute("style", "opacity: 0;");
    document.body.innerHTML += `
    <section id="filesystem" style="width: 0px;" class="${window.settings.hideDotfiles ? "hideDotfiles" : ""} ${window.settings.fsListView ? "list-view" : ""}">
    </section>
    <section id="keyboard" style="opacity:0;">
    </section>`;
    window.keyboard = await Keyboard.create({
        layout: settings.keyboard,
        container: "keyboard",
    });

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

    // Initialize the terminal
    const shellContainer = document.getElementById("main_shell");
    shellContainer.innerHTML += `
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
        </div>`;
    document.getElementById("main_shell_tabs").addEventListener("click", (e) => {
        const tab = e.target.closest("[data-shell-tab]");
        if (tab) window.focusShellTab(Number(tab.dataset.shellTab));
    });
    window.term = {
        0: new Terminal({
            role: "client",
            parentId: "terminal0",
            port: window.settings.port || 3000,
        }),
    };
    window.currentTerm = 0;
    window.term[0].onprocesschange = (p) => {
        const label = document.createElement("p");
        label.textContent = `MAIN - ${p}`;
        document.getElementById("shell_tab0").replaceChildren(label);
    };
    // Prevent losing hardware keyboard focus on the terminal when using touch keyboard
    window.onmouseup = () => {
        if (window.keyboard.linkedToTerm) window.term[window.currentTerm].term.focus();
    };
    window.term[0].term.writeln(
        "\x1b[1m" + `Welcome to eDEX-UI v${edexAppInfo.version} - Electron v${edexAppInfo.electronVersion}` + "\x1b[0m"
    );

    await _delay(100);

    window.fsDisp = new FilesystemDisplay({
        parentId: "filesystem",
    });

    await _delay(200);

    document.getElementById("filesystem").setAttribute("style", "opacity: 1;");

    // Resend terminal CWD to fsDisp if we're hot reloading
    if (window.performance.navigation.type === 1) {
        window.term[window.currentTerm].resendCWD();
    }

    await _delay(200);

    window.updateCheck = new UpdateChecker();
}

window.themeChanger = async (theme) => {
    await window.edex.settings.setThemeOverride(theme);
    setTimeout(() => {
        window.location.reload(true);
    }, 100);
};

window.remakeKeyboard = async (layout) => {
    document.getElementById("keyboard").innerHTML = "";
    window.keyboard = await Keyboard.create({
        layout: layout || settings.keyboard,
        container: "keyboard",
    });
    await window.edex.settings.setKbOverride(layout);
};

window.focusShellTab = async (number) => {
    window.audioManager.folder.play();

    if (number !== window.currentTerm && window.term[number]) {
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
        const res = await window.edex.terminal.spawn();
        if (!res.ok) {
            document.getElementById("shell_tab" + number).innerHTML = "<p>ERROR</p>";
        } else {
            const port = res.port;

            window.term[number] = new Terminal({
                role: "client",
                parentId: "terminal" + number,
                port,
            });

            window.term[number].onclose = () => {
                delete window.term[number].onprocesschange;
                document.getElementById("shell_tab" + number).innerHTML = "<p>EMPTY</p>";
                document.getElementById("terminal" + number).innerHTML = "";
                window.term[number].term.dispose();
                delete window.term[number];
                window.useAppShortcut("PREVIOUS_TAB");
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
window.openSettings = async () => {
    if (document.getElementById("settingsEditor")) return;

    // Build lists of available keyboards, themes, monitors
    let keyboards = "",
        themes = "",
        monitors = "",
        ifaces = "";
    (await window.edex.assets.listKeyboards()).forEach((kb) => {
        if (kb === window.settings.keyboard) return;
        keyboards += `<option>${window._escapeHtml(kb)}</option>`;
    });
    (await window.edex.assets.listThemes()).forEach((th) => {
        if (th === window.settings.theme) return;
        themes += `<option>${window._escapeHtml(th)}</option>`;
    });
    for (let i = 0; i < (await window.edex.app.getAllDisplays()).length; i++) {
        if (i !== window.settings.monitor) monitors += `<option>${i}</option>`;
    }
    const nets = await window.si.networkInterfaces();
    nets.forEach((net) => {
        if (net.iface !== window.mods.netstat.iface) ifaces += `<option>${window._escapeHtml(net.iface)}</option>`;
    });

    // Unlink the tactile keyboard from the terminal emulator to allow filling in the settings fields
    window.keyboard.detach();

    new Modal(
        {
            type: "custom",
            titleHtml: `Settings <i>(v${window._escapeHtml(edexAppInfo.version)})</i>`,
            html: `<table id="settingsEditor">
                    <tr>
                        <th>Key</th>
                        <th>Description</th>
                        <th>Value</th>
                    </tr>
                    <tr>
                        <td>shell</td>
                        <td>The program to run as a terminal emulator</td>
                        <td><input type="text" id="settingsEditor-shell" value="${window._escapeHtml(window.settings.shell)}"></td>
                    </tr>
                    <tr>
                        <td>shellArgs</td>
                        <td>Arguments to pass to the shell</td>
                        <td><input type="text" id="settingsEditor-shellArgs" value="${window._escapeHtml(Array.isArray(window.settings.shellArgs) ? window.settings.shellArgs.join(" ") : window.settings.shellArgs || "")}"></td>
                    </tr>
                    <tr>
                        <td>cwd</td>
                        <td>Working Directory to start in</td>
                        <td><input type="text" id="settingsEditor-cwd" value="${window._escapeHtml(window.settings.cwd)}"></td>
                    </tr>
                    <tr>
                        <td>env</td>
                        <td>Custom shell environment override</td>
                        <td><input type="text" id="settingsEditor-env" value="${window._escapeHtml(window.settings.env ? (typeof window.settings.env === "string" ? window.settings.env : JSON.stringify(window.settings.env)) : "")}"></td>
                    </tr>
                    <tr>
                        <td>username</td>
                        <td>Custom username to display at boot</td>
                        <td><input type="text" id="settingsEditor-username" value="${window._escapeHtml(window.settings.username || "")}"></td>
                    </tr>
                    <tr>
                        <td>keyboard</td>
                        <td>On-screen keyboard layout code</td>
                        <td><select id="settingsEditor-keyboard">
                            <option>${window._escapeHtml(window.settings.keyboard)}</option>
                            ${keyboards}
                        </select></td>
                    </tr>
                    <tr>
                        <td>theme</td>
                        <td>Name of the theme to load</td>
                        <td><select id="settingsEditor-theme">
                            <option>${window._escapeHtml(window.settings.theme)}</option>
                            ${themes}
                        </select></td>
                    </tr>
                    <tr>
                        <td>termFontSize</td>
                        <td>Size of the terminal text in pixels</td>
                        <td><input type="number" id="settingsEditor-termFontSize" value="${window._escapeHtml(window.settings.termFontSize)}"></td>
                    </tr>
                    <tr>
                        <td>audio</td>
                        <td>Activate audio sound effects</td>
                        <td><select id="settingsEditor-audio">
                            <option>${window.settings.audio}</option>
                            <option>${!window.settings.audio}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>audioVolume</td>
                        <td>Set default volume for sound effects (0.0 - 1.0)</td>
                        <td><input type="number" id="settingsEditor-audioVolume" value="${window._escapeHtml(window.settings.audioVolume || "1.0")}"></td>
                    </tr>
                    <tr>
                        <td>disableFeedbackAudio</td>
                        <td>Disable recurring feedback sound FX (input/output, mostly)</td>
                        <td><select id="settingsEditor-disableFeedbackAudio">
                            <option>${window.settings.disableFeedbackAudio}</option>
                            <option>${!window.settings.disableFeedbackAudio}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>port</td>
                        <td>Local port to use for UI-shell connection</td>
                        <td><input type="number" id="settingsEditor-port" value="${window._escapeHtml(window.settings.port)}"></td>
                    </tr>
                    <tr>
                        <td>pingAddr</td>
                        <td>IPv4 address to test Internet connectivity</td>
                        <td><input type="text" id="settingsEditor-pingAddr" value="${window._escapeHtml(window.settings.pingAddr || "1.1.1.1")}"></td>
                    </tr>
                    <tr>
                        <td>clockHours</td>
                        <td>Clock format (12/24 hours)</td>
                        <td><select id="settingsEditor-clockHours">
                            <option>${window.settings.clockHours === 12 ? "12" : "24"}</option>
                            <option>${window.settings.clockHours === 12 ? "24" : "12"}</option>
                        </select></td>
                    <tr>
                        <td>monitor</td>
                        <td>Which monitor to spawn the UI in (defaults to primary display)</td>
                        <td><select id="settingsEditor-monitor">
                            ${typeof window.settings.monitor !== "undefined" ? "<option>" + window.settings.monitor + "</option>" : ""}
                            ${monitors}
                        </select></td>
                    </tr>
                    <tr>
                        <td>nointro</td>
                        <td>Skip the intro boot log and logo${window.settings.nointroOverride ? " (Currently overridden by CLI flag)" : ""}</td>
                        <td><select id="settingsEditor-nointro">
                            <option>${window.settings.nointro}</option>
                            <option>${!window.settings.nointro}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>nocursor</td>
                        <td>Hide the mouse cursor${window.settings.nocursorOverride ? " (Currently overridden by CLI flag)" : ""}</td>
                        <td><select id="settingsEditor-nocursor">
                            <option>${window.settings.nocursor}</option>
                            <option>${!window.settings.nocursor}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>iface</td>
                        <td>Override the interface used for network monitoring</td>
                        <td><select id="settingsEditor-iface">
                            <option>${window._escapeHtml(window.mods.netstat.iface)}</option>
                            ${ifaces}
                        </select></td>
                    </tr>
                    <tr>
                        <td>allowWindowed</td>
                        <td>Allow using F11 key to set the UI in windowed mode</td>
                        <td><select id="settingsEditor-allowWindowed">
                            <option>${window.settings.allowWindowed}</option>
                            <option>${!window.settings.allowWindowed}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>keepGeometry</td>
                        <td>Try to keep a 16:9 aspect ratio in windowed mode</td>
                        <td><select id="settingsEditor-keepGeometry">
                            <option>${window.settings.keepGeometry === false ? "false" : "true"}</option>
                            <option>${window.settings.keepGeometry === false ? "true" : "false"}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>excludeThreadsFromToplist</td>
                        <td>Display threads in the top processes list</td>
                        <td><select id="settingsEditor-excludeThreadsFromToplist">
                            <option>${window.settings.excludeThreadsFromToplist}</option>
                            <option>${!window.settings.excludeThreadsFromToplist}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>hideDotfiles</td>
                        <td>Hide files and directories starting with a dot in file display</td>
                        <td><select id="settingsEditor-hideDotfiles">
                            <option>${window.settings.hideDotfiles}</option>
                            <option>${!window.settings.hideDotfiles}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>fsListView</td>
                        <td>Show files in a more detailed list instead of an icon grid</td>
                        <td><select id="settingsEditor-fsListView">
                            <option>${window.settings.fsListView}</option>
                            <option>${!window.settings.fsListView}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>experimentalGlobeFeatures</td>
                        <td>Toggle experimental features for the network globe</td>
                        <td><select id="settingsEditor-experimentalGlobeFeatures">
                            <option>${window.settings.experimentalGlobeFeatures}</option>
                            <option>${!window.settings.experimentalGlobeFeatures}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>experimentalFeatures</td>
                        <td>Toggle Chrome's experimental web features (DANGEROUS)</td>
                        <td><select id="settingsEditor-experimentalFeatures">
                            <option>${window.settings.experimentalFeatures}</option>
                            <option>${!window.settings.experimentalFeatures}</option>
                        </select></td>
                    </tr>
                </table>
                <h6 id="settingsEditorStatus">Loaded values from memory</h6>
                <br>`,
            buttons: [
                {
                    label: "Open in External Editor",
                    action: async () => {
                        await window.edex.shell.openPath(settingsFile);
                        await window.edex.window.minimize();
                    },
                },
                { label: "Save to Disk", action: () => window.writeSettingsFile() },
                { label: "Reload UI", action: () => window.location.reload(true) },
                {
                    label: "Restart eDEX",
                    action: () => {
                        window.edex.app.relaunch();
                        window.edex.app.quit();
                    },
                },
            ],
        },
        () => {
            // Link the keyboard back to the terminal
            window.keyboard.attach();

            // Focus back on the term
            window.term[window.currentTerm].term.focus();
        }
    );
};

window.writeFile = async (path) => {
    try {
        await window.edex.fs.writeFile(path, document.getElementById("fileEdit").value);
        const status = document.getElementById("fedit-status");
        const saved = document.createElement("i");
        saved.textContent = "File saved.";
        status.replaceChildren(saved);
    } catch (err) {
        const status = document.getElementById("fedit-status");
        const failed = document.createElement("i");
        failed.textContent = `Save failed: ${err.message}`;
        status.replaceChildren(failed);
    }
};

window.writeSettingsFile = async () => {
    window.settings = {
        shell: document.getElementById("settingsEditor-shell").value,
        shellArgs: document.getElementById("settingsEditor-shellArgs").value,
        cwd: document.getElementById("settingsEditor-cwd").value,
        env: document.getElementById("settingsEditor-env").value,
        username: document.getElementById("settingsEditor-username").value,
        keyboard: document.getElementById("settingsEditor-keyboard").value,
        theme: document.getElementById("settingsEditor-theme").value,
        termFontSize: Number(document.getElementById("settingsEditor-termFontSize").value),
        audio: document.getElementById("settingsEditor-audio").value === "true",
        audioVolume: Number(document.getElementById("settingsEditor-audioVolume").value),
        disableFeedbackAudio: document.getElementById("settingsEditor-disableFeedbackAudio").value === "true",
        pingAddr: document.getElementById("settingsEditor-pingAddr").value,
        clockHours: Number(document.getElementById("settingsEditor-clockHours").value),
        port: Number(document.getElementById("settingsEditor-port").value),
        monitor: Number(document.getElementById("settingsEditor-monitor").value),
        nointro: document.getElementById("settingsEditor-nointro").value === "true",
        nocursor: document.getElementById("settingsEditor-nocursor").value === "true",
        iface: document.getElementById("settingsEditor-iface").value,
        allowWindowed: document.getElementById("settingsEditor-allowWindowed").value === "true",
        forceFullscreen: window.settings.forceFullscreen,
        keepGeometry: document.getElementById("settingsEditor-keepGeometry").value === "true",
        excludeThreadsFromToplist: document.getElementById("settingsEditor-excludeThreadsFromToplist").value === "true",
        hideDotfiles: document.getElementById("settingsEditor-hideDotfiles").value === "true",
        fsListView: document.getElementById("settingsEditor-fsListView").value === "true",
        experimentalGlobeFeatures: document.getElementById("settingsEditor-experimentalGlobeFeatures").value === "true",
        experimentalFeatures: document.getElementById("settingsEditor-experimentalFeatures").value === "true",
    };

    Object.keys(window.settings).forEach((key) => {
        if (window.settings[key] === "undefined" || window.settings[key] === undefined) {
            delete window.settings[key];
        }
    });

    try {
        await window.edex.settings.saveSettings(window.settings);
        document.getElementById("settingsEditorStatus").innerText =
            "New values written to settings.json file at " + new Date().toTimeString();
    } catch (err) {
        document.getElementById("settingsEditorStatus").innerText = `Save failed: ${err.message}`;
    }
};

window.toggleFullScreen = async () => {
    const useFullscreen = await window.edex.window.toggleFullscreen();

    //Update settings
    window.lastWindowState["useFullscreen"] = useFullscreen;
};

// Display available keyboard shortcuts and custom shortcuts helper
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
                        await window.edex.shell.openPath(shortcutsFile);
                        await window.edex.window.minimize();
                    },
                },
                { label: "Reload UI", action: () => window.location.reload(true) },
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
            window.location.reload(true);
            return true;
        default:
            console.warn(`Unknown "${action}" app shortcut action`);
            return false;
    }
};

// Global keyboard shortcuts (main owns registration; the renderer only
// supplies the list and receives trigger events — see #361 for the
// blur/unregister, focus/re-register lifecycle).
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
window.onresize = () => {
    if (typeof window.currentTerm !== "undefined") {
        if (typeof window.term[window.currentTerm] !== "undefined") {
            window.term[window.currentTerm].fit();
        }
    }
};

// See #413
window.resizeTimeout = null;
window.edex.window.onResize(() => {
    if (settings.keepGeometry === false) return;
    clearTimeout(window.resizeTimeout);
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
