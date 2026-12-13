// Window namespace of the window.edex bridge: fullscreen, size,
// minimize/maximize, DevTools (dev builds only).
import type { BridgeContext } from "./context.js";

export function registerWindow(ctx: BridgeContext): void {
    const { ipc, handle, getWin, reject, writeFileAtomicSync, lastWindowStateFile, signale, screen, app } = ctx;
    // window
    handle(ipc, "edex:window:toggleFullscreen", () => {
        const w = getWin();
        const next = !w.isFullScreen();
        w.setFullScreen(next);
        // Persist via the same window-state file the renderer used to write
        // itself (§2.7) — main owns the file now.
        try {
            writeFileAtomicSync(lastWindowStateFile, JSON.stringify({ useFullscreen: next }, null, 4));
        } catch (err) {
            signale.warn(`Could not persist window state: ${(err as Error).message}`);
        }
        return next;
    });
    handle(ipc, "edex:window:setFullscreen", (e, on) => {
        if (typeof on !== "boolean") reject("setFullscreen argument must be a boolean");
        getWin().setFullScreen(on as boolean);
        return on;
    });
    handle(ipc, "edex:window:isFullscreen", () => getWin().isFullScreen());
    handle(ipc, "edex:window:minimize", () => {
        getWin().minimize();
        return true;
    });
    handle(ipc, "edex:window:setSize", (e, w, h) => {
        if (!Number.isInteger(w) || !Number.isInteger(h)) reject("setSize arguments must be integers");
        // Clamp to sane bounds (§2.7) and to the current display's work
        // area, so the renderer's 16:9 resize loop can never grow the
        // window past the output.
        const workArea = screen.getDisplayMatching(getWin().getBounds()).workArea;
        getWin().setSize(
            Math.min(workArea.width, Math.max(320, w as number)),
            Math.min(workArea.height, Math.max(320, h as number))
        );
        return true;
    });
    handle(ipc, "edex:window:getSize", () => getWin().getSize());
    handle(ipc, "edex:window:isMaximized", () => getWin().isMaximized());
    handle(ipc, "edex:window:unmaximize", () => {
        getWin().unmaximize();
        return true;
    });
    handle(ipc, "edex:window:toggleDevTools", () => {
        if (app.isPackaged) reject("DevTools are disabled in packaged builds");
        getWin().webContents.toggleDevTools();
        return true;
    });
}
