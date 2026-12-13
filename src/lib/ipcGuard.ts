// IPC sender validation + payload caps for every bridge handler.
const MAX_PAYLOAD_BYTES = 12 * 1024 * 1024;
const MAX_STRING_LENGTH = 10 * 1024 * 1024;
const MAX_ARRAY_LENGTH = 10000;
const MAX_OBJECT_KEYS = 1000;
const MAX_DEPTH = 8;
const MAX_ARGS = 8;

// Structural subsets of the Electron objects this guard touches,
// so the sender/payload semantics stay testable without Electron.
export interface IpcGuardWebContents {
    mainFrame: object;
    send(channel: string, ...args: unknown[]): void;
}

export interface IpcGuardWindow {
    isDestroyed(): boolean;
    webContents: IpcGuardWebContents;
}

export interface IpcGuardEvent {
    sender?: unknown;
    senderFrame?: { url?: unknown } | null;
}

export interface IpcGuardLogger {
    warn(message: string): void;
}

export interface IpcMainLike {
    handle(channel: string, listener: (event: IpcGuardEvent, ...args: unknown[]) => unknown): void;
    on(channel: string, listener: (event: IpcGuardEvent, ...args: unknown[]) => void): void;
}

let appWindow: IpcGuardWindow | null = null;
let logger: IpcGuardLogger | null = null;

export function setAppWindow(win: IpcGuardWindow, log?: IpcGuardLogger): void {
    appWindow = win;
    if (log) logger = log;
}

export function assertSender(event: IpcGuardEvent | null | undefined): void {
    if (!appWindow || appWindow.isDestroyed()) {
        throw new Error("IPC rejected: app window not created");
    }
    if (!event || event.sender !== appWindow.webContents) {
        throw new Error("IPC rejected: sender is not the app window");
    }
    const frame = event.senderFrame;
    if (frame) {
        if (frame !== appWindow.webContents.mainFrame) {
            throw new Error("IPC rejected: sender is not the main frame");
        }
        const url = typeof frame.url === "string" ? frame.url : "";
        if (!url.startsWith("file:") || !(url.split(/[?#]/)[0] ?? "").endsWith("/ui.html")) {
            throw new Error("IPC rejected: sender frame is not ui.html");
        }
    }
}

function estimatePayloadSize(value: unknown, depth: number): number {
    if (depth > MAX_DEPTH) throw new Error("IPC payload too deeply nested");
    if (value === null || value === undefined) return 8;
    switch (typeof value) {
        case "string":
            if (value.length > MAX_STRING_LENGTH) throw new Error("IPC payload string too large");
            return value.length * 2;
        case "number":
        case "boolean":
            return 8;
        case "object": {
            if (Array.isArray(value)) {
                if (value.length > MAX_ARRAY_LENGTH) throw new Error("IPC payload array too large");
                return value.reduce((sum, item) => sum + estimatePayloadSize(item, depth + 1), 16);
            }
            if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
                const bytes = value.byteLength || 0;
                if (bytes > MAX_PAYLOAD_BYTES) throw new Error("IPC payload too large");
                return bytes;
            }
            const record = value as Record<string, unknown>;
            const keys = Object.keys(record);
            if (keys.length > MAX_OBJECT_KEYS) throw new Error("IPC payload object too large");
            return keys.reduce((sum, key) => sum + key.length * 2 + estimatePayloadSize(record[key], depth + 1), 16);
        }
        default:
            throw new Error(`IPC payload contains unsupported type: ${typeof value}`);
    }
}

export function assertPayload(args: readonly unknown[]): void {
    if (args.length > MAX_ARGS) throw new Error("IPC payload has too many arguments");
    const total = args.reduce<number>((sum, arg) => sum + estimatePayloadSize(arg, 0), 0);
    if (total > MAX_PAYLOAD_BYTES) throw new Error("IPC payload too large");
}

export function handle(
    ipc: IpcMainLike,
    channel: string,
    fn: (event: IpcGuardEvent, ...args: unknown[]) => unknown
): void {
    ipc.handle(channel, async (event, ...args) => {
        assertSender(event);
        assertPayload(args);
        return fn(event, ...args);
    });
}

export function on(ipc: IpcMainLike, channel: string, fn: (event: IpcGuardEvent, ...args: unknown[]) => void): void {
    ipc.on(channel, (event, ...args) => {
        try {
            assertSender(event);
            assertPayload(args);
        } catch (err) {
            if (logger) logger.warn(`Bridge validation: ${(err as Error).message} (${channel})`);
            return;
        }
        fn(event, ...args);
    });
}

export function getAppWindow(): IpcGuardWindow | null {
    return appWindow && !appWindow.isDestroyed() ? appWindow : null;
}
