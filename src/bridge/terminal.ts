// Terminal namespace of the window.edex bridge: theme colors,
// per-launch socket token lookup, renderer->terminal forwarding.

import Color from "color";
import { computeTerminalColors } from "../lib/terminalColors.js";
import { reserveExtraTerminalSlot, releaseExtraTerminalSlot } from "../lib/terminalSlots.js";
import type { ExtraTerminals } from "../lib/terminalSlots.js";
import { isPortFree, isBindConflict } from "../lib/portProbe.js";
import type { BridgeContext } from "./context.js";

// The terminal-server surface the bridge touches
// (classes/terminal.class.js, still untyped).
export interface TerminalLike {
    port: number;
    token: string;
    whenListening: Promise<void>;
    _ttyExited: boolean;
    tty: { _cwd?: string };
    close(): void;
    onclosed: ((code: number, signal?: number) => void) | null;
    onopened: ((pid: number) => void) | null;
    onresized: ((cols: unknown, rows: unknown) => void) | null;
    ondisconnected: ((code: number, reason: unknown) => void) | null;
}

export interface TerminalSpawnOptions {
    role: string;
    shell: string;
    params: string[];
    cwd: string;
    env: Record<string, string | undefined>;
    port: number;
    onCwdChange: (cwd: string) => void;
}

export interface TerminalSpawnDeps {
    Terminal: new (options: TerminalSpawnOptions) => TerminalLike;
    settings: { shell: string; shellArgs: string[]; cwd: string };
    cleanEnv: Record<string, string | undefined>;
    extraTtys: ExtraTerminals;
    getMainTty: () => TerminalLike;
}

// Populated by _boot.js as terminals are created; getConnection
// rejects unknown ports.
export const terminalRegistry = new Map<number, TerminalLike>();

export function registerTerminal(ctx: BridgeContext): void {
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
        const term = terminalRegistry.get(port as number);
        if (!term) reject(`no terminal on port ${port}`);
        return { port: port as number, token: term!.token };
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

// Extra-terminal spawn for tabs. Registered from initApp once the
// main terminal, settings and shell env exist; deps carry that
// per-launch state.
export function registerTerminalSpawn(ctx: BridgeContext, deps: TerminalSpawnDeps): void {
    const { ipc, handle, signale, fsCaps } = ctx;
    const { Terminal, settings, cleanEnv, extraTtys, getMainTty } = deps;
    handle(ipc, "edex:terminal:spawn", async () => {
        // Reserve a slot, probe its port, spawn. Any failure gives
        // the slot back: a synchronous Terminal throw or
        // a busy port used to leak the {} placeholder, and four
        // failures permanently killed tab creation.
        const triedBusy = new Set<number>();
        for (;;) {
            const port = reserveExtraTerminalSlot(extraTtys, triedBusy);
            if (port === null) {
                signale.error("TTY spawn denied (Reason: exceeded max TTYs number)");
                return { ok: false, error: "max number of ttys reached" };
            }
            if (!(await isPortFree(port))) {
                releaseExtraTerminalSlot(extraTtys, port);
                triedBusy.add(port);
                signale.warn(`Extra TTY port ${port} is in use; trying the next slot.`);
                continue;
            }
            signale.pending(`Creating new TTY process on port ${port}`);
            let term: TerminalLike | null;
            try {
                term = new Terminal({
                    role: "server",
                    shell: settings.shell,
                    params: settings.shellArgs,
                    cwd: getMainTty().tty._cwd || settings.cwd,
                    env: cleanEnv,
                    port,
                    onCwdChange: (cwd) => fsCaps.grantRoot(cwd),
                });
            } catch (err) {
                releaseExtraTerminalSlot(extraTtys, port);
                signale.error(`TTY spawn failed on port ${port}: ${(err as Error).message}`);
                return { ok: false, error: `terminal spawn failed: ${(err as Error).message}` };
            }
            // Confirm the bind before telling the renderer the
            // port: the probe above is a TOCTOU window, and a port
            // taken in between used to hand the tab a dead socket.
            // On conflict, tear down and try the next slot.
            try {
                await term.whenListening;
            } catch (err) {
                term.close();
                releaseExtraTerminalSlot(extraTtys, port);
                if (isBindConflict(err)) {
                    triedBusy.add(port);
                    signale.warn(`Extra TTY port ${port} was taken before bind; trying the next slot.`);
                    continue;
                }
                signale.error(`TTY spawn failed on port ${port}: ${(err as Error).message}`);
                return { ok: false, error: `terminal spawn failed: ${(err as Error).message}` };
            }
            if (term._ttyExited) {
                term.close();
                releaseExtraTerminalSlot(extraTtys, port);
                signale.error(`TTY spawn failed on port ${port}: shell exited during startup`);
                return { ok: false, error: "terminal spawn failed: shell exited during startup" };
            }
            terminalRegistry.set(term.port, term);
            signale.success(`New terminal back-end initialized at ${port}`);
            term.onclosed = (code, signal) => {
                term!.ondisconnected = () => {};
                term!.close();
                terminalRegistry.delete(term!.port);
                signale.complete(`TTY exited at ${port}`, code, signal);
                extraTtys[term!.port] = null;
                term = null;
            };
            term.onopened = (pid) => {
                signale.success(`TTY ${port} connected to frontend (process PID ${pid})`);
            };
            term.onresized = () => {};
            term.ondisconnected = () => {
                term!.onclosed = () => {};
                term!.close();
                terminalRegistry.delete(term!.port);
                extraTtys[term!.port] = null;
                term = null;
            };

            extraTtys[port] = term;
            return { ok: true, port };
        }
    });
}
