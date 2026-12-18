// Terminal server on Bun.Terminal + Bun.serve websockets.
// Replaces node-pty + ws; the wire contract (loopback bind,
// subprotocol token, single client, text frames) is unchanged so
// the renderer's xterm AttachAddon needs no changes.
import { execFile } from "node:child_process";
import { readlink } from "node:fs";
import { constants, type } from "node:os";
import { normalizeWsMessage } from "../lib/normalizeWsMessage.js";
import { sanitizeTerminalEnv } from "../lib/terminalEnv.js";
import { generateTerminalToken, isAuthorizedTerminalClient } from "../lib/terminalAuth.js";

// Minimal Bun surface used here; the repo has no @types/bun yet.
interface BunTerminal {
    write(data: string): void;
    resize(cols: number, rows: number): void;
    close(): void;
}
interface BunSubprocess {
    pid: number;
    exited: Promise<number>;
    signalCode: string | null;
    terminal: BunTerminal;
    kill(signal?: string): void;
}
interface BunSocket {
    send(data: string): number;
    close(code?: number, reason?: string): void;
    readonly bufferedAmount?: number;
}
interface BunServer {
    stop(closeActiveConnections?: boolean): void;
    requestIP(req: Request): { address: string } | null;
    upgrade(req: Request, opts: { headers: Record<string, string> }): boolean;
}
interface BunLike {
    spawn(
        cmd: string[],
        opts: {
            cwd?: string;
            env: Record<string, string>;
            terminal: {
                cols: number;
                rows: number;
                name: string;
                data: (terminal: BunTerminal, data: Uint8Array) => void;
            };
        }
    ): BunSubprocess;
    serve(opts: {
        hostname: string;
        port: number;
        fetch: (req: Request, server: BunServer) => Response | undefined;
        websocket: {
            maxPayloadLength: number;
            open: (ws: BunSocket) => void;
            message: (ws: BunSocket, msg: string | Buffer) => void;
            close: (ws: BunSocket, code: number, reason: string) => void;
        };
    }): BunServer;
}
const Bun = (globalThis as unknown as { Bun: BunLike }).Bun;

export interface TerminalServerOptions {
    port?: number;
    shell?: string;
    params: string[];
    cwd?: string;
    env: Record<string, string | undefined>;
    onCwdChange?: (cwd: string) => void;
    // Push to the renderer, replacing the old ipc sender capture.
    // Channels: "New cwd" | "New process" | "Fallback cwd".
    onPush: (channel: string, ...args: unknown[]) => void;
}

// Shared 1s tick for server terminals: one timer for all tabs
// instead of one interval per terminal (max 5).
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

const EARLY_BUFFER_CAP = 256 * 1024;

// Cap the pre-connect ring buffer without splitting a surrogate
// pair or an ANSI escape sequence: after slicing to the cap,
// drop through the first newline so the flush starts at a line
// boundary (a partial escape at the head renders as garbage).
function trimEarlyBuffer(buffer: string): string {
    if (buffer.length <= EARLY_BUFFER_CAP) return buffer;
    let trimmed = buffer.slice(-EARLY_BUFFER_CAP);
    const newline = trimmed.indexOf("\n");
    if (newline >= 0) trimmed = trimmed.slice(newline + 1);
    else if (/^[\uDC00-\uDFFF]/.test(trimmed)) trimmed = trimmed.slice(1);
    return trimmed;
}

export class TerminalServer {
    port: number;
    token: string;
    whenListening: Promise<void>;
    _ttyExited = false;
    _cwd: string | undefined;
    _process: string | undefined;
    onclosed: (exitCode: number, signal?: number) => void = () => {};
    onopened: (pid: number) => void = () => {};
    onresized: (cols: unknown, rows: unknown) => void = () => {};
    ondisconnected: (code: number, reason: unknown) => void = () => {};

    private _proc: BunSubprocess | null = null;
    // Shell spawns on first Resize (or shortly after ws open):
    // spawning at 80x24 in the constructor printed the prompt,
    // then the client's fit resize SIGWINCHed bash into printing
    // it a second time. Deferred spawn prints it once, at size.
    private _spawnEnv: Record<string, string> = {};
    private _spawnCwd: string | undefined;
    private _spawnTimer: ReturnType<typeof setTimeout> | null = null;
    private _queuedInput = "";
    private _server: BunServer | null = null;
    private _client: BunSocket | null = null;
    // Set synchronously in fetch before upgrade: _client is only
    // assigned in websocket.open, so without this two concurrent
    // authorized upgrades could both pass the single-client check.
    private _pendingClient = false;
    // Output produced before the renderer connects (login banner,
    // fast-exiting shell): ring-buffered and flushed on open
    // instead of dropped. Capped; oldest bytes go first.
    private _earlyBuffer = "";
    // Coalescing: PTY chunks batch for up to 8ms / 64KiB before a
    // ws frame, so `yes`/big cat does not become thousands of
    // tiny frames + xterm writes. If the socket is backpressured
    // the buffer is held (capped, drop-oldest) and retried.
    private _outBuffer = "";
    private _flushTimer: ReturnType<typeof setTimeout> | null = null;
    private _decoder = new TextDecoder();
    private _tornDown = false;
    private _rendererReady = false;
    private _disableCWDtracking = false;
    private _nextTickUpdateTtyCWD = false;
    private _nextTickUpdateProcess = false;
    private _lastCwdProbe = 0;
    private _lastProcessProbe = 0;
    private _processProbeWanted = true;
    private _unregisterTick: () => void;
    private _opts: TerminalServerOptions;

    constructor(opts: TerminalServerOptions) {
        this._opts = opts;
        this.port = opts.port || 3000;
        this.token = generateTerminalToken();

        const rawEnv: Record<string, string> = {};
        for (const [k, v] of Object.entries(opts.env || process.env)) {
            if (typeof v === "string") rawEnv[k] = v;
        }
        const env = sanitizeTerminalEnv(rawEnv);
        env.TERM = env.TERM || "xterm-256color";
        this._spawnEnv = env;
        this._spawnCwd = opts.cwd || process.env.PWD;

        this._unregisterTick = _registerTerminalTicker(() => this._tick());

        // Loopback-only bind + per-launch token: this socket is a
        // shell, so it must not be reachable from the LAN or by
        // other local processes/web pages. Bun.serve throws on
        // bind conflict; convert to whenListening rejection so
        // the caller's port-retry path works as before.
        let resolveListening!: () => void;
        let rejectListening!: (err: Error) => void;
        this.whenListening = new Promise<void>((resolve, reject) => {
            resolveListening = resolve;
            rejectListening = reject;
        });
        try {
            this._server = Bun.serve({
                hostname: "127.0.0.1",
                port: this.port,
                fetch: (req, server) => {
                    if (this._client || this._pendingClient) {
                        return new Response("terminal busy", { status: 403 });
                    }
                    const authorized = isAuthorizedTerminalClient(
                        {
                            remoteAddress: server.requestIP(req)?.address,
                            protocols: req.headers.get("sec-websocket-protocol"),
                        },
                        this.token
                    );
                    if (!authorized) return new Response("unauthorized", { status: 403 });
                    this._pendingClient = true;
                    if (server.upgrade(req, { headers: { "Sec-WebSocket-Protocol": "edex-terminal" } })) {
                        return undefined;
                    }
                    this._pendingClient = false;
                    return new Response("upgrade failed", { status: 400 });
                },
                websocket: {
                    maxPayloadLength: 1024 * 1024,
                    open: (ws) => {
                        this._pendingClient = false;
                        this._client = ws;
                        if (this._earlyBuffer) {
                            this._outBuffer = this._earlyBuffer + this._outBuffer;
                            this._earlyBuffer = "";
                            this._flushOutput();
                        }
                        if (this._proc) this.onopened(this.pid);
                        else if (!this._spawnTimer) {
                            this._spawnTimer = setTimeout(() => this._spawnShell(), 500);
                            this._spawnTimer.unref?.();
                        }
                    },
                    message: (ws, msg) => {
                        if (ws !== this._client) return;
                        // Writing user input to the pty is the
                        // terminal's purpose; the socket is
                        // token-authenticated and loopback-only.
                        // codeql[js/code-injection]
                        this.write(normalizeWsMessage(msg));
                    },
                    close: (ws, code, reason) => {
                        if (ws !== this._client) return;
                        this._client = null;
                        this._pendingClient = false;
                        // Rotate the token: a reconnect must fetch
                        // a fresh connection through the bridge.
                        this.token = generateTerminalToken();
                        this.ondisconnected(code, reason);
                    },
                },
            });
            resolveListening();
        } catch (err) {
            console.error(`Terminal websocket error on port ${this.port}:`, (err as Error).message);
            rejectListening(err as Error);
        }
    }

    get pid(): number {
        return this._proc?.pid ?? 0;
    }

    private _spawnShell(cols = 80, rows = 24): void {
        if (this._proc || this._tornDown) return;
        if (this._spawnTimer) clearTimeout(this._spawnTimer);
        this._spawnTimer = null;
        const opts = this._opts;
        const proc = Bun.spawn(
            [
                opts.shell || "bash",
                ...(opts.params.length > 0 ? opts.params : process.platform === "win32" ? [] : ["--login"]),
            ],
            {
                ...(this._spawnCwd ? { cwd: this._spawnCwd } : {}),
                env: this._spawnEnv,
                terminal: {
                    cols,
                    rows,
                    name: this._spawnEnv.TERM as string,
                    data: (_terminal, data) => this._onData(data),
                },
            }
        );
        this._proc = proc;
        proc.exited.then((exitCode) => {
            this._ttyExited = true;
            const tail = this._decoder.decode();
            if (tail) {
                this._emitText(tail);
                this._flushOutput();
            }
            const signal = proc.signalCode
                ? constants.signals[proc.signalCode as keyof typeof constants.signals]
                : undefined;
            this.onclosed(exitCode, signal);
        });
        if (this._queuedInput) {
            const queued = this._queuedInput;
            this._queuedInput = "";
            this.write(queued);
        }
        if (this._client) this.onopened(proc.pid);
    }

    // Bridge reads tty._cwd for extra-tab spawn cwd.
    get tty(): { pid: number; _cwd: string | undefined; _process: string | undefined } {
        return { pid: this.pid, _cwd: this._cwd, _process: this._process };
    }

    write(data: string): void {
        if (this._ttyExited || this._tornDown) return;
        if (!this._proc) {
            this._queuedInput += data;
            return;
        }
        try {
            this._proc.terminal.write(data);
        } catch {
            // PTY already closed.
        }
    }

    resize(cols: number, rows: number): void {
        if (!this._proc) {
            const valid = Number.isFinite(cols) && Number.isFinite(rows) && cols > 0 && rows > 0;
            this._spawnShell(valid ? cols : 80, valid ? rows : 24);
            return;
        }
        try {
            this._proc.terminal.resize(cols, rows);
        } catch {
            //Keep going, it'll work anyways.
        }
    }

    kill(): void {
        if (!this._proc) {
            // Killed before first Resize spawned the shell:
            // report closure so tab teardown still runs.
            if (this._spawnTimer) clearTimeout(this._spawnTimer);
            this._spawnTimer = null;
            if (!this._ttyExited) {
                this._ttyExited = true;
                this.onclosed(0, constants.signals.SIGHUP);
            }
            return;
        }
        try {
            this._proc.kill("SIGHUP");
        } catch {
            // Already exited.
        }
    }

    // Renderer -> terminal messages, formerly ipc
    // "terminal_channel-<port>" with sender capture.
    handleRendererMessage(args: unknown[]): void {
        switch (args[0]) {
            case "Renderer startup":
                this._rendererReady = true;
                if (!this._disableCWDtracking && this._cwd) {
                    this._opts.onPush("New cwd", this._cwd);
                }
                if (this._disableCWDtracking) {
                    this._opts.onPush("Fallback cwd", this._opts.cwd || process.env.PWD);
                }
                break;
            case "Resize":
                this.resize(Number(args[1]), Number(args[2]));
                this.onresized(args[1], args[2]);
                break;
            default:
                return;
        }
    }

    close(): void {
        if (this._tornDown) return;
        this._tornDown = true;
        this._unregisterTick();
        if (this._flushTimer) clearTimeout(this._flushTimer);
        this._flushTimer = null;
        this._outBuffer = "";
        this._earlyBuffer = "";
        if (this._client) {
            try {
                this._client.close();
            } catch {
                // Already closed.
            }
            this._client = null;
        }
        if (this._server) {
            this._server.stop(true);
            this._server = null;
        }
        if (this._spawnTimer) clearTimeout(this._spawnTimer);
        this._spawnTimer = null;
        this.kill();
        try {
            this._proc?.terminal.close();
        } catch {
            // Already exited.
        }
    }

    private _onData(data: Uint8Array): void {
        // Tick flags regardless of client presence: cwd/process
        // tracking must start even if output preceded the connect.
        this._nextTickUpdateTtyCWD = true;
        this._nextTickUpdateProcess = true;
        // Streaming decode: a multibyte char split across PTY
        // reads must not reach xterm as replacement chars.
        const text = this._decoder.decode(data, { stream: true });
        if (!text) return;
        this._emitText(text);
    }

    private _emitText(text: string): void {
        if (!this._client) {
            this._earlyBuffer = trimEarlyBuffer(this._earlyBuffer + text);
            return;
        }
        this._outBuffer += text;
        if (this._outBuffer.length >= 64 * 1024) {
            this._flushOutput();
        } else if (!this._flushTimer) {
            this._flushTimer = setTimeout(() => {
                this._flushTimer = null;
                this._flushOutput();
            }, 8);
            this._flushTimer.unref?.();
        }
    }

    private _flushOutput(): void {
        if (this._flushTimer) {
            clearTimeout(this._flushTimer);
            this._flushTimer = null;
        }
        const client = this._client;
        if (!client || !this._outBuffer) return;
        // Backpressure: hold (bounded) instead of piling frames
        // into the socket; Bun.Terminal has no pause, so beyond
        // the cap the oldest output is dropped — xterm scrollback
        // would discard it anyway, and unbounded buffering OOMs.
        if ((client.bufferedAmount ?? 0) > 1024 * 1024) {
            if (this._outBuffer.length > 4 * 1024 * 1024) {
                this._outBuffer = this._outBuffer.slice(-4 * 1024 * 1024);
            }
            this._flushTimer = setTimeout(() => {
                this._flushTimer = null;
                this._flushOutput();
            }, 16);
            this._flushTimer.unref?.();
            return;
        }
        const chunk = this._outBuffer;
        this._outBuffer = "";
        let sent: number;
        try {
            sent = client.send(chunk);
        } catch {
            // Websocket closed; keep the bytes for the next client
            // via the early buffer rather than losing them.
            this._earlyBuffer = trimEarlyBuffer(chunk + this._earlyBuffer);
            return;
        }
        if (sent === 0) {
            // Dropped (socket closing): same rescue as a throw,
            // instead of silently eating output mid-stream.
            this._earlyBuffer = trimEarlyBuffer(chunk + this._earlyBuffer);
        } else if (sent === -1 && !this._flushTimer) {
            // Queued under backpressure: retry the next flush
            // shortly rather than piling on more frames now.
            this._flushTimer = setTimeout(() => {
                this._flushTimer = null;
                this._flushOutput();
            }, 16);
            this._flushTimer.unref?.();
        }
    }

    private _tick(): void {
        // cwd/process probes spawn lsof/ps; run each at most
        // every 2s and only after terminal data.
        if (
            this._nextTickUpdateTtyCWD &&
            this._disableCWDtracking === false &&
            Date.now() - this._lastCwdProbe >= 2000
        ) {
            this._nextTickUpdateTtyCWD = false;
            this._lastCwdProbe = Date.now();
            this._getTtyCWD()
                .then((cwd) => {
                    if (this._cwd === cwd) return;
                    this._cwd = cwd;
                    this._processProbeWanted = true;
                    if (typeof this._opts.onCwdChange === "function") this._opts.onCwdChange(cwd);
                    if (this._rendererReady) this._opts.onPush("New cwd", cwd);
                })
                .catch((e) => {
                    if (!this._tornDown) {
                        console.log("Error while tracking TTY working directory: ", e);
                        this._disableCWDtracking = true;
                        if (this._rendererReady) {
                            this._opts.onPush("Fallback cwd", this._opts.cwd || process.env.PWD);
                        }
                    }
                });
        }

        if (
            this._rendererReady &&
            this._nextTickUpdateProcess &&
            (this._processProbeWanted || Date.now() - this._lastProcessProbe >= 10000) &&
            Date.now() - this._lastProcessProbe >= 2000
        ) {
            this._nextTickUpdateProcess = false;
            this._processProbeWanted = false;
            this._lastProcessProbe = Date.now();
            this._getTtyProcess()
                .then((proc) => {
                    if (this._process === proc) return;
                    this._process = proc;
                    if (this._rendererReady) this._opts.onPush("New process", proc);
                })
                .catch((e) => {
                    if (!this._tornDown) {
                        console.log("Error while retrieving TTY subprocess: ", e);
                        if (this._rendererReady) this._opts.onPush("New process", "");
                    }
                });
        }
    }

    private _getTtyCWD(): Promise<string> {
        return new Promise((resolve, reject) => {
            switch (type()) {
                case "Linux":
                    readlink(`/proc/${this.pid}/cwd`, (e: Error | null, cwd: string) => {
                        if (e !== null) reject(e);
                        else resolve(cwd);
                    });
                    break;
                case "Darwin":
                    // execFile with an argv array: pid is a number
                    // from Bun.spawn, no shell parses this.
                    execFile(
                        "lsof",
                        ["-a", "-d", "cwd", "-p", String(this.pid), "-Fn"],
                        (e: Error | null, stdout: string) => {
                            if (e !== null) {
                                reject(e);
                            } else {
                                const line = stdout
                                    .split("\n")
                                    .filter((l: string) => l.startsWith("n"))
                                    .pop();
                                if (line) resolve(line.slice(1).trim());
                                else reject(new Error("lsof returned no cwd"));
                            }
                        }
                    );
                    break;
                default:
                    reject(new Error("Unsupported OS"));
            }
        });
    }

    private _getTtyProcess(): Promise<string> {
        return new Promise((resolve, reject) => {
            switch (type()) {
                case "Linux":
                case "Darwin":
                    execFile("ps", ["-o", "comm=", "-g", String(this.pid)], (e: Error | null, stdout: string) => {
                        if (e !== null) {
                            reject(e);
                        } else {
                            const lines = stdout
                                .split("\n")
                                .map((l: string) => l.trim())
                                .filter(Boolean);
                            resolve(lines.length ? (lines[lines.length - 1] as string) : "");
                        }
                    });
                    break;
                default:
                    reject(new Error("Unsupported OS"));
            }
        });
    }
}
