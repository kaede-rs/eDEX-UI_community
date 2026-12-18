<script module lang="ts">
    // Minimal shape of the xterm.js instance (UMD global
    // window.Terminal, loaded lazily by _renderer; see below).
    export type XTermLike = {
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
    export type TerminalClientOptions = {
        role: string;
        parentId: string;
        port?: number;
        retryConnect?: boolean;
    };
    // Imperative instance shape, identical to the old TerminalClient
    // class instance: window.term[0..4] holds these objects and
    // callers assign oncwdchange/onprocesschange/onclose after
    // creation, so the component reads them off the handle at call
    // time.
    export type TerminalClientHandle = {
        xTerm: new (options: Record<string, unknown>) => XTermLike;
        term: XTermLike;
        port: number;
        cwd: string;
        socket: WebSocket | null;
        oncwdchange: (cwd: string | null) => void;
        onprocesschange: ((process: string) => void) | undefined;
        onclose: ((e: unknown) => void) | undefined;
        fit: () => void;
        resize: (cols: number, rows: number) => void;
        write: (cmd: string) => void;
        writelr: (cmd: string) => void;
        resendCWD: () => void;
        clipboard: {
            copy: () => Promise<boolean | undefined>;
            paste: () => Promise<void>;
            didCopy: boolean;
        };
    };
</script>

<script lang="ts">
    import { loadScriptOnce } from "../../lib/pollWhileVisible.js";
    import { sanitizePasteText } from "../../lib/pasteSanitize.js";
    import { terminalFitCorrection } from "../../lib/terminalFit.js";
    import { terminalFontSize } from "../../lib/terminalFontSize.js";

    // Svelte port of classes/terminalClient.class.ts. This component
    // renders no markup of its own: xterm imperatively owns the
    // pre#terminalN element the shell already created, exactly as
    // before. All initialization runs synchronously in the instance
    // script so mount() returns with handle.term usable, matching
    // the class constructor (callers writeln/focus immediately).
    // No <style>: main_shell.css stays global and untouched.
    // Props are read once at creation, as in the class constructor.
    let props: { options: TerminalClientOptions; handle: TerminalClientHandle } = $props();
    // svelte-ignore state_referenced_locally -- handle/props settled at mount, never reassigned
    const { options: opts, handle } = props;

    // Renderer globals produced elsewhere (see _renderer.ts /
    // types/globals.d.ts); structural local view, resolved at call
    // time as in the classic-script layout.
    const w = window as unknown as {
        Terminal: new (options: Record<string, unknown>) => XTermLike;
        AttachAddon: { AttachAddon: new (socket: WebSocket) => unknown };
        FitAddon: { FitAddon: new () => { proposeDimensions: () => { cols: number; rows: number } | undefined } };
        WebglAddon: { WebglAddon: new () => { onContextLoss: (cb: () => void) => void; dispose: () => void } };
        theme: {
            terminal: Record<string, string | number | boolean | undefined> & {
                fontSize?: number;
                cursorBlink?: boolean;
                cursorStyle?: string;
                allowTransparency?: boolean;
                fontFamily?: string;
                fontWeight?: string;
                fontWeightBold?: string;
                letterSpacing?: number;
                lineHeight?: number;
                foreground?: string;
                background?: string;
                cursor?: string;
                cursorAccent?: string;
                selection?: string;
            };
            colors: Record<string, string | undefined>;
        };
        settings: {
            termFontSize: number;
            allowWindowed?: boolean;
            experimentalGlobeFeatures?: boolean;
        };
        termColors: Record<string, string> | undefined;
        keyboard?: { keydownHandler: (e: KeyboardEvent) => void };
        passwordMode: string;
        audioManager: Record<string, { play: () => void }>;
        mods: { globe: { addTemporaryConnectedMarker: (ip: string) => void } };
        toggleFullScreen: () => void;
        edex: {
            terminal: {
                send: (port: number, ...args: unknown[]) => void;
                onMessage: (port: number, handler: (...args: string[]) => void) => () => void;
                getConnection: (port: number) => Promise<{ port: number; token: string }>;
            };
            app: { getAppInfo: () => Promise<{ terminalPort: number }> };
            clipboard: {
                readText: () => Promise<string>;
                writeText: (text: string) => Promise<unknown>;
            };
        };
    };

    if (opts.role !== "client") throw new Error("Unknown purpose");
    if (!opts.parentId) throw new Error("Missing options");

    // UMD browser builds loaded via <script> in ui.html:
    // xterm sets window.Terminal directly; the addons set
    // namespace objects (window.FitAddon.FitAddon, ...).
    const xTerm = w.Terminal;
    const { AttachAddon } = w.AttachAddon;
    const { FitAddon } = w.FitAddon;

    let port = opts.port || 3000;
    let cwd = "";
    handle.xTerm = xTerm;
    handle.port = port;
    handle.cwd = cwd;
    handle.oncwdchange = () => {};

    function sendSizeToServer(): void {
        let cols = term.cols.toString();
        let rows = term.rows.toString();
        while (cols.length < 3) {
            cols = "0" + cols;
        }
        while (rows.length < 3) {
            rows = "0" + rows;
        }
        w.edex.terminal.send(port, "Resize", cols, rows);
    }

    // Terminal palette: computed in main (edex.terminal
    // .computeColors, cached as window.termColors by _loadTheme)
    // because `color` is CJS-only. If the cache is missing (theme
    // load failed), fall back to the unfiltered base colors.
    const termColors = w.termColors || {};

    // Configured size is physical px (upstream/XWayland DPR 1);
    // divide by devicePixelRatio so native-Wayland fractional
    // scaling doesn't enlarge glyphs. See lib/terminalFontSize.js.
    const configuredFontSize = w.theme.terminal.fontSize || w.settings.termFontSize || 15;

    const term = new xTerm({
        cols: 80,
        rows: 24,
        cursorBlink: w.theme.terminal.cursorBlink !== false,
        cursorStyle: w.theme.terminal.cursorStyle || "block",
        allowTransparency: w.theme.terminal.allowTransparency || false,
        fontFamily: w.theme.terminal.fontFamily || "Fira Mono",
        fontSize: terminalFontSize(configuredFontSize, window.devicePixelRatio),
        fontWeight: w.theme.terminal.fontWeight || "normal",
        fontWeightBold: w.theme.terminal.fontWeightBold || "bold",
        letterSpacing: w.theme.terminal.letterSpacing || 0,
        lineHeight: w.theme.terminal.lineHeight || 1,
        scrollback: 1500,
        bellStyle: "none",
        theme: {
            foreground: w.theme.terminal.foreground,
            background: w.theme.terminal.background,
            cursor: w.theme.terminal.cursor,
            cursorAccent: w.theme.terminal.cursorAccent,
            selection: w.theme.terminal.selection,
            black: w.theme.colors.black || termColors.black || "#2e3436",
            red: w.theme.colors.red || termColors.red || "#cc0000",
            green: w.theme.colors.green || termColors.green || "#4e9a06",
            yellow: w.theme.colors.yellow || termColors.yellow || "#c4a000",
            blue: w.theme.colors.blue || termColors.blue || "#3465a4",
            magenta: w.theme.colors.magenta || termColors.magenta || "#75507b",
            cyan: w.theme.colors.cyan || termColors.cyan || "#06989a",
            white: w.theme.colors.white || termColors.white || "#d3d7cf",
            brightBlack: w.theme.colors.brightBlack || termColors.brightBlack || "#555753",
            brightRed: w.theme.colors.brightRed || termColors.brightRed || "#ef2929",
            brightGreen: w.theme.colors.brightGreen || termColors.brightGreen || "#8ae234",
            brightYellow: w.theme.colors.brightYellow || termColors.brightYellow || "#fce94f",
            brightBlue: w.theme.colors.brightBlue || termColors.brightBlue || "#729fcf",
            brightMagenta: w.theme.colors.brightMagenta || termColors.brightMagenta || "#ad7fa8",
            brightCyan: w.theme.colors.brightCyan || termColors.brightCyan || "#34e2e2",
            brightWhite: w.theme.colors.brightWhite || termColors.brightWhite || "#eeeeec",
        },
    });
    handle.term = term;
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(document.getElementById(opts.parentId));
    // Ligatures first, so the WebGL glyph atlas picks up the
    // font-feature settings (upstream guidance); WebGL layered
    // on top with a DOM-renderer fallback — a failed context
    // must not throw at terminal construction. The ligatures
    // addon ships ESM-only; dynamic import() from the file://
    // page loads it sandboxed. Failure is a quiet
    // no-op, not a warning on every terminal creation.
    (async () => {
        try {
            const { LigaturesAddon } = await import(
                // @ts-ignore -- ESM-only addon, no types; path is relative to ui.html at runtime
                "./node_modules/@xterm/addon-ligatures/lib/addon-ligatures.mjs"
            );
            term.loadAddon(new LigaturesAddon());
        } catch {
            // Ligatures unavailable; terminal works without.
        }
        try {
            await loadScriptOnce("node_modules/@xterm/addon-webgl/lib/addon-webgl.js");
            const webglAddon = new w.WebglAddon.WebglAddon();
            webglAddon.onContextLoss(() => webglAddon.dispose());
            term.loadAddon(webglAddon);
        } catch (e) {
            console.warn("WebGL renderer unavailable, using the DOM renderer.", e);
        }
    })();
    term.attachCustomKeyEventHandler((e) => {
        // Terminal may connect before the on-screen keyboard
        // exists (early creation); hardware keys still work.
        if (w.keyboard) w.keyboard.keydownHandler(e);
        return true;
    });
    // Prevent soft-keyboard on touch devices #733. Scoped to
    // this terminal's own textarea: the old
    // document-wide query hit every tab's textarea on each
    // construction, and the F11 handler below only ever bound
    // to the first tab's.
    const parent = document.getElementById(opts.parentId) as HTMLElement;
    parent.querySelectorAll(".xterm-helper-textarea").forEach((textarea) => textarea.setAttribute("readonly", "readonly"));
    term.focus();

    // Announce + subscribe for the current port; re-run when
    // a connect retry learns the main terminal moved ports
    // (bind-conflict retry in main), so cwd/process updates
    // follow the socket to the new channel.
    let unsubscribeMessages: (() => void) | null = null;
    function announceToServer(): void {
        if (unsubscribeMessages) unsubscribeMessages();
        w.edex.terminal.send(port, "Renderer startup");
        unsubscribeMessages = w.edex.terminal.onMessage(port, (...args: string[]) => {
            switch (args[0]) {
                case "New cwd":
                    cwd = args[1] as string;
                    handle.cwd = cwd;
                    handle.oncwdchange(cwd);
                    break;
                case "Fallback cwd":
                    cwd = "FALLBACK |-- " + (args[1] as string);
                    handle.cwd = cwd;
                    handle.oncwdchange(cwd);
                    break;
                case "New process":
                    if (handle.onprocesschange) {
                        handle.onprocesschange(args[1] as string);
                    }
                    break;
                default:
                    return;
            }
        });
    }
    announceToServer();
    handle.resendCWD = () => {
        handle.oncwdchange(cwd || null);
    };

    // The terminal socket requires a per-launch token that
    // main delivers only through the bridge; the
    // server binds loopback and rejects tokenless handshakes,
    // so other local processes / web pages cannot get a shell.
    let socket: WebSocket | null = null;
    handle.socket = null;
    let socketQueue: string[] = [];
    let socketQueueBytes = 0;
    // onclose fires exactly once: the socket close event and
    // a failed connect attempt both lead here, and the tab
    // teardown behind onclose is not idempotent.
    let closeNotified = false;
    function notifyClose(e: unknown): void {
        if (closeNotified) return;
        closeNotified = true;
        if (handle.onclose) handle.onclose(e);
    }
    async function connectOnce(): Promise<void> {
        const connection = await w.edex.terminal.getConnection(port);
        // Token in the subprotocol header, not the URL.
        const newSocket = new WebSocket(`ws://127.0.0.1:${connection.port}/`, ["edex-terminal", connection.token]);
        socket = newSocket;
        handle.socket = newSocket;
        newSocket.addEventListener("message", onSocketMessage);
        await new Promise<void>((resolve, reject) => {
            let opened = false;
            newSocket.onopen = () => {
                opened = true;
                const attachAddon = new AttachAddon(newSocket);
                term.loadAddon(attachAddon);
                for (const queued of socketQueue) newSocket.send(queued);
                socketQueue = [];
                socketQueueBytes = 0;
                fit();
                resolve();
            };
            newSocket.onerror = (e) => {
                console.warn("Terminal socket error", e);
            };
            newSocket.onclose = (e) => {
                if (opened) {
                    notifyClose(e);
                } else {
                    reject(new Error(`could not connect on port ${connection.port}`));
                }
            };
        });
    }
    // The main terminal retries for a while: it is created
    // before the server exists, and main may move it to the
    // next port when the probed one is taken in the
    // probe->bind window, so each attempt re-reads the
    // actual port from getAppInfo. Extra tabs spawn only
    // after main confirms the bind, so one attempt is
    // enough there and failure tears the tab down promptly.
    async function connectSocket(): Promise<void> {
        const attempts = opts.retryConnect ? 40 : 1;
        let lastError: Error | null = null;
        for (let attempt = 0; attempt < attempts; attempt++) {
            if (opts.retryConnect) {
                try {
                    const info = await w.edex.app.getAppInfo();
                    if (Number.isInteger(info.terminalPort) && info.terminalPort !== port) {
                        port = info.terminalPort;
                        handle.port = port;
                        announceToServer();
                    }
                } catch {
                    // Keep the current port; connect may still work.
                }
            }
            try {
                await connectOnce();
                return;
            } catch (err) {
                lastError = err as Error;
            }
            if (attempt + 1 < attempts) {
                await new Promise<void>((resolve) => setTimeout(resolve, 250));
            }
        }
        throw lastError || new Error("terminal connect failed");
    }

    let lastSoundFX = Date.now();
    let lastRefit = Number.NaN; // unset until first fit(), as in the class
    function onSocketMessage(e: MessageEvent): void {
        const d = Date.now();

        if (d - lastSoundFX > 100) {
            if (w.passwordMode === "false") w.audioManager.stdout!.play();
            lastSoundFX = d;
        }
        if (d - lastRefit > 10000) {
            fit();
        }

        // See #397
        if (!w.settings.experimentalGlobeFeatures) return;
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
                w.mods.globe.addTemporaryConnectedMarker(ip);
            });
        }
    }
    connectSocket().catch((e) => {
        console.warn("Terminal socket connect failed", e);
        term.writeln(`\x1b[1m[terminal disconnected: ${e.message}]\x1b[0m`);
        notifyClose(e);
    });

    parent.addEventListener("wheel", (e) => {
        term.scrollLines(Math.round(e.deltaY / 10));
    });
    let lastTouchY: number | null = null;
    parent.addEventListener("touchstart", (e) => {
        lastTouchY = e.targetTouches[0]!.screenY;
    });
    parent.addEventListener("touchmove", (e) => {
        if (lastTouchY) {
            const y = e.changedTouches[0]!.screenY;
            const deltaY = y - lastTouchY;
            lastTouchY = y;
            term.scrollLines(-Math.round(deltaY / 10));
        }
    });
    parent.addEventListener("touchend", () => {
        lastTouchY = null;
    });
    parent.addEventListener("touchcancel", () => {
        lastTouchY = null;
    });

    (parent.querySelector(".xterm-helper-textarea") as HTMLElement).addEventListener("keydown", (e) => {
        if (e.key === "F11" && w.settings.allowWindowed) {
            e.preventDefault();
            w.toggleFullScreen();
        }
    });

    function fit(): void {
        lastRefit = Date.now();
        // Re-derive on every fit so moving the window to an
        // output with a different scale keeps physical size.
        const effectiveFontSize = terminalFontSize(configuredFontSize, window.devicePixelRatio);
        if (Math.abs(term.options.fontSize - effectiveFontSize) > 0.01) {
            term.options.fontSize = effectiveFontSize;
        }
        const proposed = fitAddon.proposeDimensions();
        if (!proposed) return;
        let { cols, rows } = proposed;

        // Custom fixes based on window ratio, see #302.
        // Window inner size, not screen.width/height:
        // multi-monitor/windowed terminals are
        // not the size of the display they sit on.
        const { x, y } = terminalFitCorrection(window.innerWidth, window.innerHeight, w.settings.termFontSize);

        cols = cols + x;
        rows = rows + y;

        if (term.cols !== cols || term.rows !== rows) {
            resize(cols, rows);
        }
    }
    handle.fit = fit;

    function resize(cols: number, rows: number): void {
        term.resize(cols, rows);
        sendSizeToServer();
    }
    handle.resize = resize;

    function write(cmd: string): void {
        if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(cmd);
        } else {
            // Bounded queue: input typed while disconnected
            // must not accumulate without limit.
            // Oldest entries drop first; there is no
            // auto-reconnect — a closed tab is recreated by
            // the tab UI, which re-reads the connection.
            socketQueue.push(cmd);
            socketQueueBytes += cmd.length;
            while (socketQueue.length > 100 || socketQueueBytes > 1024 * 1024) {
                socketQueueBytes -= (socketQueue.shift() as string).length;
            }
        }
    }
    handle.write = write;

    handle.writelr = (cmd: string) => {
        write(cmd + "\r");
    };

    handle.clipboard = {
        copy: async () => {
            if (!term.hasSelection()) return false;
            await w.edex.clipboard.writeText(term.getSelection());
            term.clearSelection();
            handle.clipboard.didCopy = true;
        },
        paste: async () => {
            // Strip bracketed-paste escapes/control chars
            // before typing into the shell: a
            // pasted ESC[201~ must not end bracketed paste
            // early and execute the rest as keystrokes.
            const text = sanitizePasteText(await w.edex.clipboard.readText());
            if (text) {
                const multiline = /[\r\n]/.test(text);
                const bracketed = term.modes && term.modes.bracketedPasteMode;
                if (multiline && bracketed) {
                    write("\x1b[200~" + text + "\x1b[201~");
                } else if (multiline && !window.confirm("Paste multiple lines into the terminal?")) {
                    handle.clipboard.didCopy = false;
                    return;
                } else {
                    write(text);
                }
            }
            handle.clipboard.didCopy = false;
        },
        didCopy: false,
    };
</script>
