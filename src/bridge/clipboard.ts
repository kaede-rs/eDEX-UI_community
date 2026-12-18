// Clipboard namespace of the window.edex bridge.
import { Utils } from "electrobun/main";
import { invoke } from "./context.js";
import type { BridgeContext } from "./context.js";

export function registerClipboardBridge(ctx: BridgeContext): void {
    const { reject } = ctx;
    // clipboard
    // Clipboard read cannot be tied to a paste gesture from main (the
    // bridge call carries no user-activation proof); it stays available
    // for the terminal paste shortcut and is recorded as a residual
    // renderer-compromise impact.
    // Electrobun returns null for empty clipboard; the renderer
    // contract is a string.
    invoke("clipboard", "readText", () => Utils.clipboardReadText() ?? "");
    invoke("clipboard", "writeText", (text) => {
        if (typeof text !== "string" || text.length > 1024 * 1024) {
            reject("clipboard text must be a string of at most 1 MiB");
        }
        Utils.clipboardWriteText(text as string);
        return true;
    });
}

export const registerClipboard = registerClipboardBridge;
