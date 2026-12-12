// App namespace of the window.edex bridge: version/paths/uptime/
// displays, focus/quit/relaunch, renderer boot-timing reports.
const fs = require("fs");
const os = require("os");
const path = require("path");

function registerApp(ctx) {
    const { ipc, handle, on, app, screen, themesDir, kblayoutsDir, fontsDir, bootTiming } = ctx;
    // app
    /** @type {boolean | null} */
    let cachedIsArch = null;
    handle(ipc, "edex:app:getAppInfo", () => {
        if (cachedIsArch === null) {
            try {
                cachedIsArch =
                    process.platform === "linux" &&
                    fs.existsSync("/etc/os-release") &&
                    fs.readFileSync("/etc/os-release", "utf-8").includes("arch");
            } catch {
                cachedIsArch = false;
            }
        }
        const isArch = cachedIsArch;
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
            terminalPort: ctx.actualTerminalPort,
        };
    });
    handle(ipc, "edex:app:getPaths", () => ({
        userData: app.getPath("userData"),
        themesDir,
        // The const is named kblayoutsDir in _boot.js; the bridge property
        // stays keyboardsDir (what the renderer reads).
        keyboardsDir: kblayoutsDir,
        fontsDir,
        geoIPCacheDir: path.join(app.getPath("userData"), "geoIPcache"),
    }));
    handle(ipc, "edex:app:getUptime", () => os.uptime());
    handle(ipc, "edex:app:getAllDisplays", () => screen.getAllDisplays());
    on(ipc, "edex:app:focus", () => {
        if (ctx.win && !ctx.win.isDestroyed()) ctx.win.focus();
    });
    // Renderer-reported boot milestones: fixed label set,
    // stamped here on the process.uptime origin so renderer and main
    // timings share one clock. rendererMs (performance.now in the
    // renderer) is logged alongside when supplied.
    const RENDERER_BOOT_LABELS = new Set(["terminal visible + focused", "first-contentful-paint"]);
    on(ipc, "edex:app:bootTiming", (e, label, rendererMs) => {
        if (!RENDERER_BOOT_LABELS.has(label)) return;
        const suffix =
            typeof rendererMs === "number" && Number.isFinite(rendererMs) && rendererMs >= 0
                ? ` (renderer +${Math.round(rendererMs)}ms)`
                : "";
        bootTiming(`${label}${suffix}`);
    });
    on(ipc, "edex:app:quit", () => app.quit());
    on(ipc, "edex:app:relaunch", () => {
        app.relaunch();
        app.exit(0);
    });
}

module.exports = { registerApp };
