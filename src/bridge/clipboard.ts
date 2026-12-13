// Clipboard namespace of the window.edex bridge.
import type { BridgeContext } from "./context.js";

export function registerClipboard(ctx: BridgeContext): void {
    const { ipc, handle, clipboard, reject } = ctx;
    // clipboard
    // Clipboard read cannot be tied to a paste gesture from main (the
    // bridge call carries no user-activation proof); it stays available
    // for the terminal paste shortcut and is recorded as a residual
    // renderer-compromise impact.
    handle(ipc, "edex:clipboard:readText", () => clipboard.readText());
    handle(ipc, "edex:clipboard:writeText", (e, text) => {
        if (typeof text !== "string" || text.length > 1024 * 1024) {
            reject("clipboard text must be a string of at most 1 MiB");
        }
        clipboard.writeText(text as string);
        return true;
    });
}
