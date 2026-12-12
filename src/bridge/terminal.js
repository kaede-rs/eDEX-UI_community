// Terminal namespace of the window.edex bridge: theme colors,
// per-launch socket token lookup, renderer->terminal forwarding.

// color 5 is ESM-only: require(esm) on Node 22.12+ returns the module
// namespace, so the callable constructor lives on `.default`.
const Color = require("color").default;
const { computeTerminalColors } = require("../lib/terminalColors.js");

// Populated by _boot.js as terminals are created; getConnection
// rejects unknown ports.
const terminalRegistry = new Map();

function registerTerminal(ctx) {
    const { ipc, handle, on, reject, signale } = ctx;
    // terminal
    handle(ipc, "edex:terminal:computeColors", (e, colorFilter, themeColor) =>
        computeTerminalColors(Color, colorFilter, themeColor)
    );
    // Per-launch terminal socket token, delivered only through this
    // bridge. The registry is populated when terminals are
    // created in app.whenReady(); unknown ports are rejected.
    handle(ipc, "edex:terminal:getConnection", (e, port) => {
        if (!Number.isInteger(port)) reject("terminal port must be an integer");
        const term = terminalRegistry.get(port);
        if (!term) reject(`no terminal on port ${port}`);
        return { port, token: term.token };
    });
    // Forward renderer -> terminal-server messages. The server registered
    // on(ipc, "terminal_channel-<port>") and expects the real IpcMainEvent
    // (it stores e.sender as its renderer), so re-emit with the same event.
    // Validated (§2.6): port is an integer, the command is "Renderer startup"
    // or "Resize", and Resize cols/rows are the zero-padded 3-digit strings
    // the client sends.
    on(ipc, "edex:terminal:send", (e, port, ...args) => {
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
}

module.exports = { registerTerminal, terminalRegistry };
