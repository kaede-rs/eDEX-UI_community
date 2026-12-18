// On-screen keyboard mount/remake. The placeholder section in
// buildShell keeps the body position; the component section
// carries the same id/initial style.
import { flushSync, mount, unmount } from "svelte";
import { loadPanelClasses } from "./panels.js";
import Keyboard from "./components/Keyboard.svelte";
import { keyboardApi, loadKeyboardLayout, type KeyboardLayout } from "./components/keyboardState.js";

let keyboardInstance: Record<string, unknown> | null = null;
function mountKeyboard(layout: KeyboardLayout): void {
    const placeholder = document.getElementById("keyboard") as HTMLElement;
    // Mount before the placeholder, then drop it: same body
    // position, and the component section carries the same
    // id/initial style the placeholder had.
    keyboardInstance = flushSync(() =>
        mount(Keyboard, { target: document.body, anchor: placeholder, props: { layout } })
    ) as Record<string, unknown>;
    placeholder.remove();
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.keyboard = keyboardApi;
}

export async function initKeyboard(): Promise<void> {
    // Panel CSS load started in boot(); awaited before first
    // keyboard use, as the class load was. A load failure throws
    // into reportBootFailure via initUI's caller instead of
    // hanging on the boot screen.
    await loadPanelClasses();
    mountKeyboard(await loadKeyboardLayout(window.settings.keyboard));
}

// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.remakeKeyboard = async (layout?: string): Promise<void> => {
    const loaded = await loadKeyboardLayout(layout || window.settings.keyboard, { fallback: false });
    if (keyboardInstance) {
        await unmount(keyboardInstance);
        keyboardInstance = null;
    }
    // unmount removed the old section; a placeholder keeps the
    // mount position (body end, after filesystem) identical.
    document.body.insertAdjacentHTML(
        "beforeend",
        `<section id="keyboard" style="opacity:0; width: 0px; overflow: hidden;"></section>`
    );
    mountKeyboard(loaded);
    await window.edex.settings.setKbOverride(layout);
};
