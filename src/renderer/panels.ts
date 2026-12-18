// Panel construction (initPanels) and the settings editor
// surface. Panel CSS load order and the 500ms fade stagger are
// visual contract, unchanged from the Vanilla renderer.
import { flushSync, mount } from "svelte";
import { loadCssOnce } from "../lib/pollWhileVisible.js";
import { runtime, type Mods } from "./context.js";
import { Modal } from "./components/modalApi.js";
import Clock from "./components/Clock.svelte";
import Sysinfo from "./components/Sysinfo.svelte";
import HardwareInspector from "./components/HardwareInspector.svelte";
import Cpuinfo from "./components/Cpuinfo.svelte";
import RamWatcher from "./components/RamWatcher.svelte";
import Toplist from "./components/Toplist.svelte";
import Netstat from "./components/Netstat.svelte";
import LocationGlobe from "./components/LocationGlobe.svelte";
import Conninfo from "./components/Conninfo.svelte";
import type { TerminalClientHandle } from "./components/TerminalClient.svelte";
// SettingsEditor is dynamic-imported at first use (modal-only
// surface; parse cost stays out of the boot bundle). The chunk
// load overlaps the option-list IPC at the use site.

// Panel CSS loads lazily in parallel with the intro/fonts, in
// the same order as before (cascade is visual contract); the
// components themselves are bundled, so no class chunks remain.
// boot() starts this; initUI/initKeyboard await it before first
// panel/keyboard use, exactly as the class load was awaited.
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
        panelClassesPromise = Promise.all(PANEL_CSS.map((href) => loadCssOnce(href)));
        // boot() starts this long before initUI awaits it; keep an
        // early failure from surfacing as an unhandled rejection.
        // Awaiting the original promise still throws into initUI.
        panelClassesPromise.catch(() => {});
    }
    return panelClassesPromise;
}
// Settings shortcut can fire during the intro, before the panel
// CSS has loaded; wait for it, then open the real editor.
const openSettingsStub = async () => {
    try {
        await loadPanelClasses();
    } catch (err) {
        console.warn(`Settings editor unavailable: panel CSS failed to load (${(err as Error).message})`);
        return;
    }
    return openSettingsReal();
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.openSettings = openSettingsStub;
// filesystemState's file editor and the settings buttons call
// these as window globals, as settingsEditor.ts published them.
// Lazy wrappers: the implementations live in the SettingsEditor
// chunk, loaded on first save (by then the editor modal has
// already pulled it in, so this resolves from cache).
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.writeFile = async (path: string) => (await import("./components/SettingsEditor.svelte")).writeFile(path);
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.writeSettingsFile = async () => (await import("./components/SettingsEditor.svelte")).writeSettingsFile();

async function openSettingsReal(): Promise<void> {
    if (document.getElementById("settingsEditor")) return;

    // Editor chunk loads in parallel with the option-list IPC.
    const editorChunk = import("./components/SettingsEditor.svelte");
    // Option lists exclude the current value, as before; the
    // component renders the current value as first option.
    const keyboards = (await window.edex.assets.listKeyboards()).filter((kb) => kb !== window.settings.keyboard);
    const themes = (await window.edex.assets.listThemes()).filter((th) => th !== window.settings.theme);
    const displays = await window.edex.app.getAllDisplays();
    const monitors: number[] = [];
    for (let i = 0; i < displays.length; i++) {
        if (i !== window.settings.monitor) monitors.push(i);
    }
    const nets = await window.si.networkInterfaces();
    const ifaces = nets.map((net) => net.iface).filter((iface) => iface !== window.mods.netstat.iface);

    // Unlink the tactile keyboard from the terminal emulator to
    // allow filling in the settings fields.
    window.keyboard.detach();

    const modal = new Modal(
        {
            type: "custom",
            titleHtml: `Settings <i>(v${window._escapeHtml(runtime.appInfo.version)})</i>`,
            html: "",
            buttons: [
                {
                    label: "Open in External Editor",
                    action: async () => {
                        await window.edex.shell.openPath(`${window.edexPaths.userData}/settings.json`);
                        await window.edex.window.minimize();
                    },
                },
                { label: "Save to Disk", action: () => window.writeSettingsFile() },
                { label: "Reload UI", action: () => window.location.reload() },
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
            window.keyboard.attach();
            (window.term[window.currentTerm] as TerminalClientHandle).term.focus();
        }
    );
    // Table + status go before the buttons container (modal.css
    // targets div:last-child), where the html template put them.
    const modalEl = document.getElementById(`modal_${modal.id}`) as HTMLElement;
    const { default: SettingsEditor } = await editorChunk;
    flushSync(() =>
        mount(SettingsEditor, {
            target: modalEl,
            anchor: modalEl.lastElementChild as HTMLElement,
            props: { keyboards, themes, monitors, ifaces },
        })
    );
}

export function initPanels(): void {
    // Initialize modules
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.mods = {} as Mods;
    window.edexState.mods = window.mods;

    // flushSync mounts: panel DOM must exist synchronously for
    // the fade query below, as with the class constructors.
    // Left column, same construction order as before.
    const leftCol = document.getElementById("mod_column_left") as HTMLElement;
    const rightCol = document.getElementById("mod_column_right") as HTMLElement;
    window.mods.clock = flushSync(() => mount(Clock, { target: leftCol }));
    window.mods.sysinfo = flushSync(() => mount(Sysinfo, { target: leftCol }));
    window.mods.hardwareInspector = flushSync(() => mount(HardwareInspector, { target: leftCol }));
    window.mods.cpuinfo = flushSync(() => mount(Cpuinfo, { target: leftCol }));
    window.mods.ramwatcher = flushSync(() => mount(RamWatcher, { target: leftCol }));
    window.mods.toplist = flushSync(() => mount(Toplist, { target: leftCol }));

    // Right column. Netstat/LocationGlobe publish their compat
    // object into window.mods on mount (live getters), replacing
    // the component instance assigned here.
    window.mods.netstat = flushSync(() => mount(Netstat, { target: rightCol })) as unknown as Mods["netstat"];
    window.mods.globe = flushSync(() => mount(LocationGlobe, { target: rightCol })) as unknown as Mods["globe"];
    window.mods.conninfo = flushSync(() => mount(Conninfo, { target: rightCol }));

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
