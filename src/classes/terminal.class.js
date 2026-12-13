// Shared 1s tick for server terminals: one timer for all tabs
// instead of one interval per terminal (max 5). Each server
// instance registers its probe callback; the timer stops when
// the last one unregisters.
const _terminalTickers = new Set();
/** @type {any} */
let _terminalTickTimer = null;
function _registerTerminalTicker(fn) {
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

class Terminal {
    /** @type {any} */ oncwdchange;
    /** @type {any} */ _socketQueue;
    /** @type {any} */ _socketQueueBytes;
    /** @type {any} */ _lastTouchY;
    /** @type {any} */ Ipc;
    /** @type {any} */ Pty;
    /** @type {any} */ Websocket;
    /** @type {any} */ _closeNotified;
    /** @type {any} */ _configuredFontSize;
    /** @type {any} */ _disableCWDtracking;
    /** @type {any} */ _lastCwdProbe;
    /** @type {any} */ _lastProcessProbe;
    /** @type {any} */ _nextTickUpdateProcess;
    /** @type {any} */ _nextTickUpdateTtyCWD;
    /** @type {any} */ _processProbeWanted;
    /** @type {any} */ _tornDown;
    /** @type {any} */ _ttyExited;
    /** @type {any} */ cwd;
    /** @type {any} */ lastSoundFX;
    /** @type {any} */ port;
    /** @type {any} */ xTerm;
    /** @type {any} */ onclose;
    /** @type {any} */ onprocesschange;
    /** @type {any} */ onclosed;
    /** @type {any} */ onopened;
    /** @type {any} */ onresize;
    /** @type {any} */ onresized;
    /** @type {any} */ ondisconnected;
    /** @type {any} */ fit;
    /** @type {any} */ resize;
    /** @type {any} */ write;
    /** @type {any} */ writelr;
    /** @type {any} */ close;
    /** @type {any} */ resendCWD;
    /** @type {any} */ clipboard;
    /** @type {any} */ term;
    /** @type {any} */ tty;
    /** @type {any} */ wss;
    /** @type {any} */ socket;
    /** @type {any} */ renderer;
    /** @type {any} */ token;
    /** @type {any} */ whenListening;
    /** @type {any} */ lastRefit;
    /** @type {any} */ _dataDisposable;
    /** @type {any} */ _ipcHandler;
    /** @type {any} */ _unregisterTick;
    /** @type {any} */ _resolveListening;
    /** @type {any} */ _rejectListening;
    /** @type {any} */ _unsubscribeMessages;
    /** @type {any} */ _announceToServer;
    /** @type {any} */ _connectOnce;
    /** @type {any} */ _connectSocket;
    /** @type {any} */ _notifyClose;
    /** @type {any} */ _onSocketMessage;
    /** @type {any} */ _sendSizeToServer;
    /** @type {any} */ _getTtyCWD;
    /** @type {any} */ _getTtyProcess;

    constructor(opts) {
        if (opts.role === "client") {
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
            const parent = /** @type {any} */ (document.getElementById(opts.parentId));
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
                this._unsubscribeMessages = window.edex.terminal.onMessage(this.port, (...args) => {
                    switch (args[0]) {
                        case "New cwd":
                            this.cwd = args[1];
                            this.oncwdchange(this.cwd);
                            break;
                        case "Fallback cwd":
                            this.cwd = "FALLBACK |-- " + args[1];
                            this.oncwdchange(this.cwd);
                            break;
                        case "New process":
                            if (this.onprocesschange) {
                                this.onprocesschange(args[1]);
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
            this._notifyClose = (e) => {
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
                await new Promise((/** @type {(value?: void) => void} */ resolve, reject) => {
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
                /** @type {any} */
                let lastError = null;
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
                        lastError = err;
                    }
                    if (attempt + 1 < attempts) {
                        await new Promise((/** @type {(value?: void) => void} */ resolve) => setTimeout(resolve, 250));
                    }
                }
                throw lastError || new Error("terminal connect failed");
            };

            this.lastSoundFX = Date.now();
            this._onSocketMessage = (e) => {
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
                let ips = text.match(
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
                this._lastTouchY = e.targetTouches[0].screenY;
            });
            parent.addEventListener("touchmove", (e) => {
                if (this._lastTouchY) {
                    const y = e.changedTouches[0].screenY;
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

            parent.querySelector(".xterm-helper-textarea").addEventListener("keydown", (e) => {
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

            this.resize = (cols, rows) => {
                this.term.resize(cols, rows);
                this._sendSizeToServer();
            };

            this.write = (cmd) => {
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
                        this._socketQueueBytes -= this._socketQueue.shift().length;
                    }
                }
            };

            this.writelr = (cmd) => {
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
        } else if (opts.role === "server") {
            // Main side only: normalizeWsMessage is a Node module (the
            // client half of this file runs in the sandboxed renderer).
            const { normalizeWsMessage } = require("../lib/normalizeWsMessage");
            const { generateTerminalToken, isAuthorizedTerminalClient } = require("../lib/terminalAuth");
            const { assertSender } = require("../lib/ipcGuard");
            this.Pty = require("node-pty");
            this.Websocket = require("ws").Server;
            this.Ipc = require("electron").ipcMain;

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
            this._getTtyCWD = (tty) => {
                return new Promise((resolve, reject) => {
                    const pid = tty.pid;
                    switch (require("os").type()) {
                        case "Linux":
                            require("fs").readlink(`/proc/${pid}/cwd`, (e, cwd) => {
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
                            require("child_process").execFile(
                                "lsof",
                                ["-a", "-d", "cwd", "-p", String(pid), "-Fn"],
                                (e, stdout) => {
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
                                }
                            );
                            break;
                        default:
                            reject("Unsupported OS");
                    }
                });
            };
            this._getTtyProcess = (tty) => {
                return new Promise((resolve, reject) => {
                    const pid = tty.pid;
                    switch (require("os").type()) {
                        case "Linux":
                        case "Darwin":
                            require("child_process").execFile("ps", ["-o", "comm=", "-g", String(pid)], (e, stdout) => {
                                if (e !== null) {
                                    reject(e);
                                } else {
                                    const lines = stdout
                                        .split("\n")
                                        .map((l) => l.trim())
                                        .filter(Boolean);
                                    resolve(lines.length ? lines[lines.length - 1] : "");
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
                                    this.renderer.send(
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
                                    this.renderer.send("terminal_channel-" + this.port, "New process", "");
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
                    cwd: opts.cwd || process.env.PWD,
                    env: opts.env || process.env,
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
            this.whenListening = new Promise((resolve, reject) => {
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
            this._ipcHandler = (e, ...args) => {
                try {
                    assertSender(e);
                } catch {
                    return;
                }
                switch (args[0]) {
                    case "Renderer startup":
                        this.renderer = e.sender;
                        if (!this._disableCWDtracking && this.tty._cwd) {
                            this.renderer.send("terminal_channel-" + this.port, "New cwd", this.tty._cwd);
                        }
                        if (this._disableCWDtracking) {
                            this.renderer.send(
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
                        this.onresized(cols, rows);
                        break;
                    }
                    default:
                        return;
                }
            };
            this.Ipc.on("terminal_channel-" + this.port, this._ipcHandler);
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
                    this.tty.write(normalizeWsMessage(msg));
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
        } else {
            throw new Error("Unknown purpose");
        }
    }
}

// Guarded: the client half runs in the sandboxed renderer (no `module`
// global); the server half is required by _boot.js in main, where the
// export applies.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        Terminal,
    };
}
