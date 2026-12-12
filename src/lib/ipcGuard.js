// IPC sender validation + payload caps (Phase 10a).
//
// Every bridge handler is registered through handle()/on() here. A
// call is only honoured when it comes from the app window's main
// frame showing ui.html — a compromised subframe, a navigated page,
// or another webContents cannot drive main. Payloads are size-capped
// before any handler runs, so a renderer cannot make main allocate
// unbounded strings/arrays/objects.
const MAX_PAYLOAD_BYTES = 12 * 1024 * 1024;
const MAX_STRING_LENGTH = 10 * 1024 * 1024;
const MAX_ARRAY_LENGTH = 10000;
const MAX_OBJECT_KEYS = 1000;
const MAX_DEPTH = 8;
const MAX_ARGS = 8;

let appWindow = null;
let logger = null;

function setAppWindow(win, log) {
    appWindow = win;
    if (log) logger = log;
}

function assertSender(event) {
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
        if (!url.startsWith("file:") || !url.split(/[?#]/)[0].endsWith("/ui.html")) {
            throw new Error("IPC rejected: sender frame is not ui.html");
        }
    }
}

function estimatePayloadSize(value, depth) {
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
            const keys = Object.keys(value);
            if (keys.length > MAX_OBJECT_KEYS) throw new Error("IPC payload object too large");
            return keys.reduce((sum, key) => sum + key.length * 2 + estimatePayloadSize(value[key], depth + 1), 16);
        }
        default:
            throw new Error(`IPC payload contains unsupported type: ${typeof value}`);
    }
}

function assertPayload(args) {
    if (args.length > MAX_ARGS) throw new Error("IPC payload has too many arguments");
    const total = args.reduce((sum, arg) => sum + estimatePayloadSize(arg, 0), 0);
    if (total > MAX_PAYLOAD_BYTES) throw new Error("IPC payload too large");
}

function handle(ipc, channel, fn) {
    ipc.handle(channel, async (event, ...args) => {
        assertSender(event);
        assertPayload(args);
        return fn(event, ...args);
    });
}

function on(ipc, channel, fn) {
    ipc.on(channel, (event, ...args) => {
        try {
            assertSender(event);
            assertPayload(args);
        } catch (err) {
            if (logger) logger.warn(`Bridge validation: ${err.message} (${channel})`);
            return;
        }
        fn(event, ...args);
    });
}

module.exports = { setAppWindow, assertSender, assertPayload, handle, on };
