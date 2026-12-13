declare global {
    interface Window {
        // NOT window.Terminal: that name belongs to the xterm UMD
        // global, which loads lazily after this module and would
        // overwrite (or be overwritten by) this class.
        TerminalClient: typeof TerminalClient;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

// Minimal shape of the xterm.js instance (UMD global window.Terminal,
// loaded lazily by _renderer; see constructor).
type XTermLike = {
    cols: number;
    rows: number;
    options: { fontSize: number };
    modes?: { bracketedPasteMode: boolean };
    loadAddon: (addon: unknown) => void;
    open: (element: HTMLElement | null) => void;
    focus: () => void;
    attachCustomKeyEventHandler: (handler: (e: KeyboardEvent) => boolean) => void;
    resize: (cols: number, rows: number) => void;
    writeln: (data: string) => void;
    scrollLines: (amount: number) => void;
    hasSelection: () => boolean;
    getSelection: () => string;
    clearSelection: () => void;
};
type TerminalClientOptions = {
    role: string;
    parentId: string;
    port?: number;
    retryConnect?: boolean;
};

// Client half of the old dual-purpose Terminal class (split for the
// ESM/TS migration): runs in the sandboxed renderer, talks to the
// server half (terminalServer.class.ts, main process) over the
// loopback websocket + bridge IPC. No node-pty/ws/electron here.
export class TerminalClient {
    declare xTerm: new (options: Record<string, unknown>) => XTermLike;
    declare term: XTermLike;
    declare port: number;
    declare cwd: string;
    declare oncwdchange: (cwd: string | null) => void;
    declare onprocesschange: ((process: string) => void) | undefined;
    declare onclose: ((e: unknown) => void) | undefined;
    declare _sendSizeToServer: () => void;
    declare _configuredFontSize: number;
    declare _unsubscribeMessages: (() => void) | null;
    declare _announceToServer: () => void;
    declare resendCWD: () => void;
    declare socket: WebSocket | null;
    declare _socketQueue: string[];
    declare _socketQueueBytes: number;
    declare _closeNotified: boolean;
    declare _notifyClose: (e: unknown) => void;
    declare _connectOnce: () => Promise<void>;
    declare _connectSocket: () => Promise<void>;
    declare lastSoundFX: number;
    declare _onSocketMessage: (e: MessageEvent) => void;
    declare lastRefit: number;
    declare _lastTouchY: number | null;
    declare fit: () => void;
    declare resize: (cols: number, rows: number) => void;
    declare write: (cmd: string) => void;
    declare writelr: (cmd: string) => void;
    declare clipboard: {
        copy: () => Promise<boolean | undefined>;
        paste: () => Promise<void>;
        didCopy: boolean;
    };

    constructor(opts: TerminalClientOptions) {
        if (opts.role !== "client") throw new Error("Unknown purpose");
        if (!opts.parentId) throw new Error("Missing options");

        // UMD browser builds loaded via <script> in ui.html (Phase
        // 5a): xterm sets window.Terminal directly; the addons set
        // namespace objects (window.FitAddon.FitAddon, ...).
        this.xTerm = window.Terminal;
        const { AttachAddon } = window.AttachAddon;
        const { FitAddon } = window.FitAddon;

        this.port = opts.port || 3000;
        this.cwd = "";
        this.oncwdchange = () => {};

        this._sendSizeToServer = () => {
            let cols = this.term.cols.toString();
            let rows = this.term.rows.toString();
            while (cols.length < 3) {
                cols = "0" + cols;
            }
            while (rows.length < 3) {
                rows = "0" + rows;
            }
            window.edex.terminal.send(this.port, "Resize", cols, rows);
        };

        // Terminal palette: computed in main (edex.terminal
        // .computeColors, cached as window.termColors by _loadTheme)
        // because `color` is CJS-only. If the cache is missing (theme
        // load failed), fall back to the unfiltered base colors.
        const termColors = window.termColors || {};

        // Configured size is physical px (upstream/XWayland DPR 1);
        // divide by devicePixelRatio so native-Wayland fractional
        // scaling doesn't enlarge glyphs. See lib/terminalFontSize.js.
        this._configuredFontSize = window.theme.terminal.fontSize || window.settings.termFontSize || 15;

        this.term = new this.xTerm({
            cols: 80,
            rows: 24,
            cursorBlink: window.theme.terminal.cursorBlink !== false,
            cursorStyle: window.theme.terminal.cursorStyle || "block",
            allowTransparency: window.theme.terminal.allowTransparency || false,
            fontFamily: window.theme.terminal.fontFamily || "Fira Mono",
            fontSize: window.terminalFontSize(this._configuredFontSize, window.devicePixelRatio),
            fontWeight: window.theme.terminal.fontWeight || "normal",
            fontWeightBold: window.theme.terminal.fontWeightBold || "bold",
            letterSpacing: window.theme.terminal.letterSpacing || 0,
            lineHeight: window.theme.terminal.lineHeight || 1,
            scrollback: 1500,
            bellStyle: "none",
            theme: {
                foreground: window.theme.terminal.foreground,
                background: window.theme.terminal.background,
                cursor: window.theme.terminal.cursor,
                cursorAccent: window.theme.terminal.cursorAccent,
                selection: window.theme.terminal.selection,
                black: window.theme.colors.black || termColors.black || "#2e3436",
                red: window.theme.colors.red || termColors.red || "#cc0000",
                green: window.theme.colors.green || termColors.green || "#4e9a06",
                yellow: window.theme.colors.yellow || termColors.yellow || "#c4a000",
                blue: window.theme.colors.blue || termColors.blue || "#3465a4",
                magenta: window.theme.colors.magenta || termColors.magenta || "#75507b",
                cyan: window.theme.colors.cyan || termColors.cyan || "#06989a",
                white: window.theme.colors.white || termColors.white || "#d3d7cf",
                brightBlack: window.theme.colors.brightBlack || termColors.brightBlack || "#555753",
                brightRed: window.theme.colors.brightRed || termColors.brightRed || "#ef2929",
                brightGreen: window.theme.colors.brightGreen || termColors.brightGreen || "#8ae234",
                brightYellow: window.theme.colors.brightYellow || termColors.brightYellow || "#fce94f",
                brightBlue: window.theme.colors.brightBlue || termColors.brightBlue || "#729fcf",
                brightMagenta: window.theme.colors.brightMagenta || termColors.brightMagenta || "#ad7fa8",
                brightCyan: window.theme.colors.brightCyan || termColors.brightCyan || "#34e2e2",
                brightWhite: window.theme.colors.brightWhite || termColors.brightWhite || "#eeeeec",
            },
        });
        const fitAddon = new FitAddon();
        this.term.loadAddon(fitAddon);
        this.term.open(document.getElementById(opts.parentId));
        // Ligatures first, so the WebGL glyph atlas picks up the
        // font-feature settings (upstream guidance); WebGL layered
        // on top with a DOM-renderer fallback — a failed context
        // must not throw at terminal construction. The ligatures
        // addon ships ESM-only; dynamic import() from the file://
        // page loads it sandboxed . Failure is a quiet
        // no-op, not a warning on every terminal creation.
        (async () => {
            try {
                const { LigaturesAddon } = await import(
                    // @ts-ignore -- ESM-only addon, no types; path is relative to ui.html at runtime
                    "./node_modules/@xterm/addon-ligatures/lib/addon-ligatures.mjs"
                );
                this.term.loadAddon(new LigaturesAddon());
            } catch {
                // Ligatures unavailable; terminal works without.
            }
            try {
                await loadScriptOnce("node_modules/@xterm/addon-webgl/lib/addon-webgl.js");
                const webglAddon = new window.WebglAddon.WebglAddon();
                webglAddon.onContextLoss(() => webglAddon.dispose());
                this.term.loadAddon(webglAddon);
            } catch (e) {
                console.warn("WebGL renderer unavailable, using the DOM renderer.", e);
            }
        })();
        this.term.attachCustomKeyEventHandler((e) => {
            // Terminal may connect before the on-screen keyboard
            // exists (early creation); hardware keys still work.
            if (window.keyboard) window.keyboard.keydownHandler(e);
            return true;
        });
        // Prevent soft-keyboard on touch devices #733. Scoped to
        // this terminal's own textarea : the old
        // document-wide query hit every tab's textarea on each
        // construction, and the F11 handler below only ever bound
        // to the first tab's.
        const parent = document.getElementById(opts.parentId) as HTMLElement;
        parent
            .querySelectorAll(".xterm-helper-textarea")
            .forEach((textarea) => textarea.setAttribute("readonly", "readonly"));
        this.term.focus();

        // Announce + subscribe for the current port; re-run when
        // a connect retry learns the main terminal moved ports
        // (bind-conflict retry in main), so cwd/process updates
        // follow the socket to the new channel.
        this._unsubscribeMessages = null;
        this._announceToServer = () => {
            if (this._unsubscribeMessages) this._unsubscribeMessages();
            window.edex.terminal.send(this.port, "Renderer startup");
            this._unsubscribeMessages = window.edex.terminal.onMessage(this.port, (...args: string[]) => {
                switch (args[0]) {
                    case "New cwd":
                        this.cwd = args[1] as string;
                        this.oncwdchange(this.cwd);
                        break;
                    case "Fallback cwd":
                        this.cwd = "FALLBACK |-- " + (args[1] as string);
                        this.oncwdchange(this.cwd);
                        break;
                    case "New process":
                        if (this.onprocesschange) {
                            this.onprocesschange(args[1] as string);
                        }
                        break;
                    default:
                        return;
                }
            });
        };
        this._announceToServer();
        this.resendCWD = () => {
            this.oncwdchange(this.cwd || null);
        };

        // The terminal socket requires a per-launch token that
        // main delivers only through the bridge ; the
        // server binds loopback and rejects tokenless handshakes,
        // so other local processes / web pages cannot get a shell.
        this.socket = null;
        this._socketQueue = [];
        this._socketQueueBytes = 0;
        // onclose fires exactly once: the socket close event and
        // a failed connect attempt both lead here, and the tab
        // teardown behind onclose is not idempotent.
        this._closeNotified = false;
        this._notifyClose = (e: unknown) => {
            if (this._closeNotified) return;
            this._closeNotified = true;
            if (this.onclose) this.onclose(e);
        };
        this._connectOnce = async () => {
            const connection = await window.edex.terminal.getConnection(this.port);
            // Token in the subprotocol header, not the URL .
            const socket = new WebSocket(`ws://127.0.0.1:${connection.port}/`, ["edex-terminal", connection.token]);
            this.socket = socket;
            socket.addEventListener("message", this._onSocketMessage);
            await new Promise<void>((resolve, reject) => {
                let opened = false;
                socket.onopen = () => {
                    opened = true;
                    const attachAddon = new AttachAddon(socket);
                    this.term.loadAddon(attachAddon);
                    for (const queued of this._socketQueue) socket.send(queued);
                    this._socketQueue = [];
                    this._socketQueueBytes = 0;
                    this.fit();
                    resolve();
                };
                socket.onerror = (e) => {
                    console.warn("Terminal socket error", e);
                };
                socket.onclose = (e) => {
                    if (opened) {
                        this._notifyClose(e);
                    } else {
                        reject(new Error(`could not connect on port ${connection.port}`));
                    }
                };
            });
        };
        // The main terminal retries for a while: it is created
        // before the server exists, and main may move it to the
        // next port when the probed one is taken in the
        // probe->bind window, so each attempt re-reads the
        // actual port from getAppInfo. Extra tabs spawn only
        // after main confirms the bind, so one attempt is
        // enough there and failure tears the tab down promptly.
        this._connectSocket = async () => {
            const attempts = opts.retryConnect ? 40 : 1;
            let lastError: Error | null = null;
            for (let attempt = 0; attempt < attempts; attempt++) {
                if (opts.retryConnect) {
                    try {
                        const info = await window.edex.app.getAppInfo();
                        if (Number.isInteger(info.terminalPort) && info.terminalPort !== this.port) {
                            this.port = info.terminalPort;
                            this._announceToServer();
                        }
                    } catch {
                        // Keep the current port; connect may still work.
                    }
                }
                try {
                    await this._connectOnce();
                    return;
                } catch (err) {
                    lastError = err as Error;
                }
                if (attempt + 1 < attempts) {
                    await new Promise<void>((resolve) => setTimeout(resolve, 250));
                }
            }
            throw lastError || new Error("terminal connect failed");
        };

        this.lastSoundFX = Date.now();
        this._onSocketMessage = (e: MessageEvent) => {
            const d = Date.now();

            if (d - this.lastSoundFX > 100) {
                if (window.passwordMode === "false") window.audioManager.stdout.play();
                this.lastSoundFX = d;
            }
            if (d - this.lastRefit > 10000) {
                this.fit();
            }

            // See #397
            if (!window.settings.experimentalGlobeFeatures) return;
            // Scan only complete recent lines, bounded: a huge
            // output burst must not regex the whole chunk.
            const text = typeof e.data === "string" ? e.data.slice(-4096) : "";
            let ips: string[] | null = text.match(
                /((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)/g
            );
            if (ips !== null && ips.length >= 1) {
                ips = ips.filter((val, index, self) => {
                    return self.indexOf(val) === index;
                });
                ips.forEach((ip) => {
                    window.mods.globe.addTemporaryConnectedMarker(ip);
                });
            }
        };
        this._connectSocket().catch((e) => {
            console.warn("Terminal socket connect failed", e);
            this.term.writeln(`\x1b[1m[terminal disconnected: ${e.message}]\x1b[0m`);
            this._notifyClose(e);
        });

        parent.addEventListener("wheel", (e) => {
            this.term.scrollLines(Math.round(e.deltaY / 10));
        });
        this._lastTouchY = null;
        parent.addEventListener("touchstart", (e) => {
            this._lastTouchY = e.targetTouches[0]!.screenY;
        });
        parent.addEventListener("touchmove", (e) => {
            if (this._lastTouchY) {
                const y = e.changedTouches[0]!.screenY;
                const deltaY = y - this._lastTouchY;
                this._lastTouchY = y;
                this.term.scrollLines(-Math.round(deltaY / 10));
            }
        });
        parent.addEventListener("touchend", () => {
            this._lastTouchY = null;
        });
        parent.addEventListener("touchcancel", () => {
            this._lastTouchY = null;
        });

        (parent.querySelector(".xterm-helper-textarea") as HTMLElement).addEventListener("keydown", (e) => {
            if (e.key === "F11" && window.settings.allowWindowed) {
                e.preventDefault();
                window.toggleFullScreen();
            }
        });

        this.fit = () => {
            this.lastRefit = Date.now();
            // Re-derive on every fit so moving the window to an
            // output with a different scale keeps physical size.
            const effectiveFontSize = window.terminalFontSize(this._configuredFontSize, window.devicePixelRatio);
            if (Math.abs(this.term.options.fontSize - effectiveFontSize) > 0.01) {
                this.term.options.fontSize = effectiveFontSize;
            }
            const proposed = fitAddon.proposeDimensions();
            if (!proposed) return;
            let { cols, rows } = proposed;

            // Custom fixes based on window ratio, see #302.
            // Window inner size, not screen.width/height
            // : multi-monitor/windowed terminals are
            // not the size of the display they sit on.
            const { x, y } = window.terminalFitCorrection(
                window.innerWidth,
                window.innerHeight,
                window.settings.termFontSize
            );

            cols = cols + x;
            rows = rows + y;

            if (this.term.cols !== cols || this.term.rows !== rows) {
                this.resize(cols, rows);
            }
        };

        this.resize = (cols: number, rows: number) => {
            this.term.resize(cols, rows);
            this._sendSizeToServer();
        };

        this.write = (cmd: string) => {
            if (this.socket && this.socket.readyState === WebSocket.OPEN) {
                this.socket.send(cmd);
            } else {
                // Bounded queue: input typed while disconnected
                // must not accumulate without limit .
                // Oldest entries drop first; there is no
                // auto-reconnect — a closed tab is recreated by
                // the tab UI, which re-reads the connection.
                this._socketQueue.push(cmd);
                this._socketQueueBytes += cmd.length;
                while (this._socketQueue.length > 100 || this._socketQueueBytes > 1024 * 1024) {
                    this._socketQueueBytes -= (this._socketQueue.shift() as string).length;
                }
            }
        };

        this.writelr = (cmd: string) => {
            this.write(cmd + "\r");
        };

        this.clipboard = {
            copy: async () => {
                if (!this.term.hasSelection()) return false;
                await window.edex.clipboard.writeText(this.term.getSelection());
                this.term.clearSelection();
                this.clipboard.didCopy = true;
            },
            paste: async () => {
                // Strip bracketed-paste escapes/control chars
                // before typing into the shell : a
                // pasted ESC[201~ must not end bracketed paste
                // early and execute the rest as keystrokes.
                const text = window.sanitizePasteText(await window.edex.clipboard.readText());
                if (text) {
                    const multiline = /[\r\n]/.test(text);
                    const bracketed = this.term.modes && this.term.modes.bracketedPasteMode;
                    if (multiline && bracketed) {
                        this.write("\x1b[200~" + text + "\x1b[201~");
                    } else if (multiline && !window.confirm("Paste multiple lines into the terminal?")) {
                        this.clipboard.didCopy = false;
                        return;
                    } else {
                        this.write(text);
                    }
                }
                this.clipboard.didCopy = false;
            },
            didCopy: false,
        };
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js) still
// resolve a bare global until they import this module; publishing
// on window keeps that working unchanged. The name is
// TerminalClient, not Terminal — window.Terminal is the xterm UMD
// global (see header).
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.TerminalClient = TerminalClient;
}

// Guarded dual export: the renderer has no `module` global
// (sandboxed); kept for Node-side consumers/tests. `Terminal` is
// the pre-split name.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        TerminalClient,
        Terminal: TerminalClient,
    };
}
