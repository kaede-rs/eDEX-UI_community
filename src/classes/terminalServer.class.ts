import { execFile } from "node:child_process";
import { readlink } from "node:fs";
import { type } from "node:os";
import { ipcMain } from "electron";
import type { IpcMain } from "electron";
import { createRequire } from "node:module";
import type { IPty, spawn as PtySpawn } from "node-pty";
import { WebSocketServer } from "ws";
import { assertSender } from "../lib/ipcGuard.js";
import type { IpcGuardEvent } from "../lib/ipcGuard.js";
import { normalizeWsMessage } from "../lib/normalizeWsMessage.js";
import { generateTerminalToken, isAuthorizedTerminalClient } from "../lib/terminalAuth.js";

declare const module: { exports: Record<string, unknown> } | undefined;

type TerminalServerOptions = {
    role: string;
    port?: number;
    shell?: string;
    params: string[];
    cwd?: string;
    env: Record<string, string | undefined>;
    onCwdChange?: (cwd: string) => void;
};
// node-pty instance plus the cwd/process probe caches stashed on it.
type Tty = IPty & { _cwd?: string; _process?: string };
type RendererLike = { send: (channel: string, ...args: unknown[]) => void };

// Shared 1s tick for server terminals: one timer for all tabs
// instead of one interval per terminal (max 5). Each server
// instance registers its probe callback; the timer stops when
// the last one unregisters.
const _terminalTickers = new Set<() => void>();
let _terminalTickTimer: ReturnType<typeof setInterval> | null = null;
function _registerTerminalTicker(fn: () => void): () => void {
    _terminalTickers.add(fn);
    if (!_terminalTickTimer) {
        _terminalTickTimer = setInterval(() => {
            for (const tick of [..._terminalTickers]) tick();
        }, 1000);
        if (_terminalTickTimer.unref) _terminalTickTimer.unref();
    }
    return () => {
        _terminalTickers.delete(fn);
        if (_terminalTickers.size === 0 && _terminalTickTimer) {
            clearInterval(_terminalTickTimer);
            _terminalTickTimer = null;
        }
    };
}

// Server half of the old dual-purpose Terminal class (split for the
// ESM/TS migration): main process only — node-pty, ws and electron
// live here and never reach the renderer bundle. The client half
// is terminalClient.class.ts.
export class TerminalServer {
    declare Pty: { spawn: typeof PtySpawn };
    declare Websocket: typeof WebSocketServer;
    declare Ipc: IpcMain;
    declare renderer: RendererLike | null;
    declare port: number;
    declare _ttyExited: boolean;
    declare _tornDown: boolean;
    declare onclosed: (exitCode: number, signal?: number) => void;
    declare onopened: (pid: number) => void;
    declare onresize: () => void;
    declare onresized: ((cols: unknown, rows: unknown) => void) | undefined;
    declare ondisconnected: (code: number, reason: unknown) => void;
    declare _disableCWDtracking: boolean;
    declare _getTtyCWD: (tty: Tty) => Promise<string>;
    declare _getTtyProcess: (tty: Tty) => Promise<string>;
    declare _nextTickUpdateTtyCWD: boolean;
    declare _nextTickUpdateProcess: boolean;
    declare _lastCwdProbe: number;
    declare _lastProcessProbe: number;
    declare _processProbeWanted: boolean;
    declare _unregisterTick: () => void;
    declare tty: Tty;
    declare token: string;
    declare wss: WebSocketServer;
    declare whenListening: Promise<void>;
    declare _resolveListening: () => void;
    declare _rejectListening: (err: Error) => void;
    declare _ipcHandler: ((e: IpcGuardEvent, ...args: unknown[]) => void) | null;
    declare _dataDisposable: { dispose: () => void } | null;
    declare close: () => void;

    constructor(opts: TerminalServerOptions) {
        if (opts.role !== "server") throw new Error("Unknown purpose");
        // node-pty loads its native pty.node at module scope.
        // Require it here, not at import time, so a broken native
        // module fails after the boot log with a named error
        // instead of killing main silently before the first log.
        const require = createRequire(import.meta.url);
        this.Pty = require("node-pty") as { spawn: typeof PtySpawn };
        // ws has no `.Server` in ESM; WebSocketServer is the
        // same constructor.
        this.Websocket = WebSocketServer;
        this.Ipc = ipcMain;

        this.renderer = null;
        this.port = opts.port || 3000;

        // Separate flags : _ttyExited is set by
        // onExit, _tornDown by close(). Sharing one flag made
        // close() early-return after shell exit, leaking the
        // interval/wss/IPC listener and colliding on respawn.
        this._ttyExited = false;
        this._tornDown = false;
        this.onclosed = () => {};
        this.onopened = () => {};
        this.onresize = () => {};
        this.ondisconnected = () => {};

        this._disableCWDtracking = false;
        this._getTtyCWD = (tty: Tty) => {
            return new Promise((resolve, reject) => {
                const pid = tty.pid;
                switch (type()) {
                    case "Linux":
                        readlink(`/proc/${pid}/cwd`, (e, cwd) => {
                            if (e !== null) {
                                reject(e);
                            } else {
                                resolve(cwd);
                            }
                        });
                        break;
                    case "Darwin":
                        // execFile with an argv array: pid is a
                        // number from node-pty, but no shell ever
                        // parses this command .
                        execFile("lsof", ["-a", "-d", "cwd", "-p", String(pid), "-Fn"], (e, stdout) => {
                            if (e !== null) {
                                reject(e);
                            } else {
                                const line = stdout
                                    .split("\n")
                                    .filter((l) => l.startsWith("n"))
                                    .pop();
                                if (line) resolve(line.slice(1).trim());
                                else reject(new Error("lsof returned no cwd"));
                            }
                        });
                        break;
                    default:
                        reject("Unsupported OS");
                }
            });
        };
        this._getTtyProcess = (tty: Tty) => {
            return new Promise((resolve, reject) => {
                const pid = tty.pid;
                switch (type()) {
                    case "Linux":
                    case "Darwin":
                        execFile("ps", ["-o", "comm=", "-g", String(pid)], (e, stdout) => {
                            if (e !== null) {
                                reject(e);
                            } else {
                                const lines = stdout
                                    .split("\n")
                                    .map((l) => l.trim())
                                    .filter(Boolean);
                                resolve(lines.length ? (lines[lines.length - 1] as string) : "");
                            }
                        });
                        break;
                    default:
                        reject("Unsupported OS");
                }
            });
        };
        this._nextTickUpdateTtyCWD = false;
        this._nextTickUpdateProcess = false;
        this._lastCwdProbe = 0;
        this._lastProcessProbe = 0;
        this._processProbeWanted = true;
        this._unregisterTick = _registerTerminalTicker(() => {
            // cwd/process probes spawn lsof/ps; run
            // each at most every 2s and only after terminal data.
            if (
                this._nextTickUpdateTtyCWD &&
                this._disableCWDtracking === false &&
                Date.now() - this._lastCwdProbe >= 2000
            ) {
                this._nextTickUpdateTtyCWD = false;
                this._lastCwdProbe = Date.now();
                this._getTtyCWD(this.tty)
                    .then((cwd) => {
                        if (this.tty._cwd === cwd) return;
                        this.tty._cwd = cwd;
                        this._processProbeWanted = true;
                        if (typeof opts.onCwdChange === "function") opts.onCwdChange(cwd);
                        if (this.renderer) {
                            this.renderer.send("terminal_channel-" + this.port, "New cwd", cwd);
                        }
                    })
                    .catch((e) => {
                        if (!this._tornDown) {
                            console.log("Error while tracking TTY working directory: ", e);
                            this._disableCWDtracking = true;
                            try {
                                (this.renderer as RendererLike).send(
                                    "terminal_channel-" + this.port,
                                    "Fallback cwd",
                                    opts.cwd || process.env.PWD
                                );
                            } catch {
                                // renderer closed
                            }
                        }
                    });
            }

            if (
                this.renderer &&
                this._nextTickUpdateProcess &&
                (this._processProbeWanted || Date.now() - this._lastProcessProbe >= 10000) &&
                Date.now() - this._lastProcessProbe >= 2000
            ) {
                this._nextTickUpdateProcess = false;
                this._processProbeWanted = false;
                this._lastProcessProbe = Date.now();
                this._getTtyProcess(this.tty)
                    .then((process) => {
                        if (this.tty._process === process) return;
                        this.tty._process = process;
                        if (this.renderer) {
                            this.renderer.send("terminal_channel-" + this.port, "New process", process);
                        }
                    })
                    .catch((e) => {
                        if (!this._tornDown) {
                            console.log("Error while retrieving TTY subprocess: ", e);
                            try {
                                (this.renderer as RendererLike).send(
                                    "terminal_channel-" + this.port,
                                    "New process",
                                    ""
                                );
                            } catch {
                                // renderer closed
                            }
                        }
                    });
            }
        });

        this.tty = this.Pty.spawn(
            opts.shell || "bash",
            opts.params.length > 0 ? opts.params : process.platform === "win32" ? [] : ["--login"],
            {
                name: opts.env.TERM || "xterm-256color",
                cols: 80,
                rows: 24,
                cwd: (opts.cwd || process.env.PWD) as string,
                env: (opts.env || process.env) as Record<string, string>,
            }
        );

        // node-pty 1.x fires onExit with a single { exitCode, signal }
        // object (0.x passed (code, signal)); destructure here so the
        // (code, signal) contract of onclosed() is preserved.
        this.tty.onExit(({ exitCode, signal }) => {
            this._ttyExited = true;
            this.onclosed(exitCode, signal);
        });

        // Loopback-only bind + per-launch token :
        // this socket is a shell, so it must not be reachable
        // from the LAN or by other local processes/web pages.
        this.token = generateTerminalToken();
        this.wss = new this.Websocket({
            host: "127.0.0.1",
            port: this.port,
            clientTracking: true,
            maxPayload: 1024 * 1024,
            handleProtocols: () => "edex-terminal",
            verifyClient: (info) => {
                if (this.wss.clients.size >= 1) return false;
                return isAuthorizedTerminalClient(
                    {
                        remoteAddress: info.req.socket.remoteAddress,
                        protocols: info.req.headers["sec-websocket-protocol"],
                    },
                    this.token
                );
            },
        });
        // Bind confirmation for the caller: the port probe and
        // this bind are a TOCTOU window, so spawn paths await
        // whenListening and retry the next port on EADDRINUSE
        // instead of leaving a silently dead terminal. Errors
        // after a successful bind only log (below); rejecting
        // an already-resolved promise is a no-op.
        this.whenListening = new Promise<void>((resolve, reject) => {
            this._resolveListening = resolve;
            this._rejectListening = reject;
        });
        this.wss.once("listening", () => this._resolveListening());
        this.wss.on("error", (err) => {
            // e.g. EADDRINUSE on respawn: log, never crash main
            // via uncaughtException .
            console.error(`Terminal websocket error on port ${this.port}:`, err.message);
            this._rejectListening(err);
        });
        this._ipcHandler = (e: IpcGuardEvent, ...args: unknown[]) => {
            try {
                assertSender(e);
            } catch {
                return;
            }
            switch (args[0]) {
                case "Renderer startup":
                    this.renderer = e.sender as RendererLike;
                    if (!this._disableCWDtracking && this.tty._cwd) {
                        this.renderer.send("terminal_channel-" + this.port, "New cwd", this.tty._cwd);
                    }
                    if (this._disableCWDtracking) {
                        (this.renderer as RendererLike).send(
                            "terminal_channel-" + this.port,
                            "Fallback cwd",
                            opts.cwd || process.env.PWD
                        );
                    }
                    break;
                case "Resize": {
                    const cols = args[1];
                    const rows = args[2];
                    try {
                        this.tty.resize(Number(cols), Number(rows));
                    } catch {
                        //Keep going, it'll work anyways.
                    }
                    (this.onresized as (cols: unknown, rows: unknown) => void)(cols, rows);
                    break;
                }
                default:
                    return;
            }
        };
        this.Ipc.on(
            "terminal_channel-" + this.port,
            this._ipcHandler as (e: IpcGuardEvent, ...args: unknown[]) => void
        );
        this.wss.on("connection", (ws) => {
            this.onopened(this.tty.pid);
            if (this._dataDisposable) this._dataDisposable.dispose();
            ws.on("close", (code, reason) => {
                if (this._dataDisposable) {
                    this._dataDisposable.dispose();
                    this._dataDisposable = null;
                }
                // Rotate the token: a reconnect must fetch a
                // fresh connection through the bridge.
                this.token = generateTerminalToken();
                this.ondisconnected(code, reason);
            });
            ws.on("message", (msg) => {
                // Writing user input to the pty is the terminal's
                // purpose; the socket is token-authenticated and
                // loopback-only.
                // codeql[js/code-injection]
                this.tty.write(normalizeWsMessage(msg as unknown as string));
            });
            this._dataDisposable = this.tty.onData((data) => {
                this._nextTickUpdateTtyCWD = true;
                this._nextTickUpdateProcess = true;
                try {
                    ws.send(data);
                } catch {
                    // Websocket closed
                }
            });
        });

        this.close = () => {
            if (this._tornDown) return;
            this._tornDown = true;
            if (this._unregisterTick) this._unregisterTick();
            if (this._dataDisposable) {
                this._dataDisposable.dispose();
                this._dataDisposable = null;
            }
            if (this._ipcHandler) {
                this.Ipc.removeListener("terminal_channel-" + this.port, this._ipcHandler);
                this._ipcHandler = null;
            }
            if (this.wss) {
                for (const client of this.wss.clients) client.terminate();
                this.wss.close();
            }
            try {
                this.tty.kill();
            } catch {
                // Already exited.
            }
        };
    }
}

// Guarded dual export: main-side consumers/tests that still
// require() this file. `Terminal` is the pre-split name. No window
// publishing — this half never runs in the renderer.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        TerminalServer,
        Terminal: TerminalServer,
    };
}
