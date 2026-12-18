// App shell boot sequence: same boot/initUI delay tables, DOM
// construction order and window publications as the Vanilla
// _renderer.ts this replaces. Shared types/helpers live in
// context.ts; panel construction in panels.ts, keyboard mount
// in keyboard.ts, shell construction + initUI in initUI.ts.
// Components render identical markup; global CSS and cascade
// order are untouched.
import { flushSync, mount } from "svelte";
import { installIntroSkip, removeIntroSkip, runtime } from "./context.js";
import { initPanels, loadPanelClasses } from "./panels.js";
import { initKeyboard } from "./keyboard.js";
import { buildShell, createMainTerminal, initUI, prepareEarlyTerminal, revealTerminal } from "./initUI.js";
import { AudioManager } from "./audiofx.js";
import { initSystemInformationProxy } from "./siProxy.js";
import { displayLine } from "./components/BootLog.svelte";
import { Modal } from "./components/modalApi.js";
import type { TerminalClientHandle } from "./components/TerminalClient.svelte";
import type { FuzzyFinderHandle } from "./components/FuzzyFinder.svelte";
import type { AudioManagerSounds, EdexBridge, EdexState, Mods } from "./context.js";
import type { Theme, ThemeInput } from "../shared/rpcSchema.js";

export type { AudioManagerSounds, EdexBridge, EdexState, Mods };
export type { EdexAppInfo, EdexPaths, RendererSettings, RendererShortcut, Theme, ThemeInput } from "./context.js";
export { installIntroSkip, removeIntroSkip } from "./context.js";
export { initPanels, loadPanelClasses, PANEL_CSS } from "./panels.js";
export { initKeyboard } from "./keyboard.js";
export {
    buildShell,
    createMainTerminal,
    initUI,
    prepareEarlyTerminal,
    revealTerminal,
    XTERM_SCRIPTS,
} from "./initUI.js";
// FuzzyFinder is dynamic-imported at first use (modal-only).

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
    runtime.appInfo = appInfo;
    runtime.paths = paths;
    // _loadTheme and the components read these as window properties
    // (window.edexPaths.fontsDir, window.edexAppInfo.platform, ...);
    // the module-level lets alone do not create window properties
    // (top-level `let` never does), so publish them here.
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.edexAppInfo = runtime.appInfo;
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.edexPaths = runtime.paths;

    // Load config
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.settings = settings;
    window.edexState.settings = settings;
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.shortcuts = shortcuts;
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.lastWindowState = lastWindowState;

    // Load CLI parameters
    window.settings.nointroOverride = runtime.appInfo.argv.nointro;
    window.settings.nocursorOverride = runtime.appInfo.argv.nocursor;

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
    window.audioManager = new AudioManager() as InstanceType<typeof AudioManager> & AudioManagerSounds;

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
// boot() is called by main.ts after App mounts the boot screen.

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

// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.themeChanger = async (theme: string): Promise<void> => {
    await window.edex.settings.setThemeOverride(theme);
    setTimeout(() => {
        window.location.reload();
    }, 100);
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
            titleHtml: `Available Keyboard Shortcuts <i>(v${window._escapeHtml(runtime.appInfo.version)})</i>`,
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
            (window.term[window.currentTerm] as TerminalClientHandle).term.focus();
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
            (window.term[window.currentTerm] as TerminalClientHandle).clipboard.copy();
            return true;
        case "PASTE":
            (window.term[window.currentTerm] as TerminalClientHandle).clipboard.paste();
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
        case "FUZZY_SEARCH": {
            const [, { default: FuzzyFinder }] = await Promise.all([
                loadPanelClasses(),
                import("./components/FuzzyFinder.svelte"),
            ]);
            const fuzzyHandle = {} as FuzzyFinderHandle;
            // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
            window.activeFuzzyFinder = fuzzyHandle;
            flushSync(() => mount(FuzzyFinder, { target: document.body, props: { handle: fuzzyHandle } }));
            return true;
        }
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
        (window.term[window.currentTerm] as TerminalClientHandle)[fn](shortcut.action);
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
    if (e.key === "F11" && !window.settings.allowWindowed) {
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
    if (runtime.appInfo.platform === "win32" && e.key === "F4" && e.altKey === true) {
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
    if (window.settings.keepGeometry === false) return;
    clearTimeout(window.resizeTimeout ?? undefined);
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.resizeTimeout = setTimeout(async () => {
        if (await window.edex.window.isFullscreen()) return false;
        if (await window.edex.window.isMaximized()) {
            await window.edex.window.unmaximize();
            // Geometry enforcement, not a user toggle: don't persist fullscreen state.
            await window.edex.window.setFullscreen(true, false);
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
// used to land on window implicitly, and BootLog's timed sequence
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
