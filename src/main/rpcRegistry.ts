// Main-process side of the envelope RPC (src/shared/rpcSchema.ts).
// Bridge modules register their handlers here by namespace/method;
// createMainRPC() wires the registry into Electrobun's typed RPC.
// The renderer is untrusted (shell-equivalent), so every envelope
// gets the same payload caps the Electron ipcGuard applied, and
// unknown namespace/method pairs are rejected, never dispatched.
import type { BrowserView } from "electrobun/main";
import { assertPayload } from "../lib/ipcGuard.js";
import type { AppRPC, EdexEnvelope } from "../shared/rpcSchema.js";

export type InvokeHandler = (...args: unknown[]) => unknown;
export type SendHandler = (...args: unknown[]) => void;
export type PushHandler = (channel: string, args: unknown[]) => void;

const invokeHandlers = new Map<string, InvokeHandler>();
const sendHandlers = new Map<string, SendHandler>();

function key(ns: string, method: string): string {
    return `${ns}:${method}`;
}

export function registerInvoke(ns: string, method: string, handler: InvokeHandler): void {
    const k = key(ns, method);
    if (invokeHandlers.has(k)) throw new Error(`RPC invoke handler already registered: ${k}`);
    invokeHandlers.set(k, handler);
}

export function registerSend(ns: string, method: string, handler: SendHandler): void {
    const k = key(ns, method);
    if (sendHandlers.has(k)) throw new Error(`RPC send handler already registered: ${k}`);
    sendHandlers.set(k, handler);
}

// Test seam: unit tests register bridge handlers against fake
// contexts in one shared process; production registers once at
// boot and never resets.
export function resetRPCRegistry(): void {
    invokeHandlers.clear();
    sendHandlers.clear();
    pushHandler = null;
    inflightInvokes = 0;
    sendBuckets.clear();
    lastSendDropWarnAt = 0;
}

// ns/method are renderer-supplied and land in log lines: bound
// the length and strip controls so a hostile envelope cannot
// forge log entries. Registered names are short identifiers.
const MAX_NAME_LENGTH = 64;
export function sanitizeRpcName(value: unknown): string {
    return (
        String(value)
            // eslint-disable-next-line no-control-regex -- matching controls is the point
            .replace(/[\u0000-\u001f\u007f]/g, "?")
            .slice(0, MAX_NAME_LENGTH)
    );
}

function validateEnvelope(envelope: EdexEnvelope): void {
    if (
        !envelope ||
        typeof envelope.ns !== "string" ||
        typeof envelope.method !== "string" ||
        envelope.ns.length === 0 ||
        envelope.method.length === 0 ||
        envelope.ns.length > MAX_NAME_LENGTH ||
        envelope.method.length > MAX_NAME_LENGTH ||
        !Array.isArray(envelope.args)
    ) {
        throw new Error("RPC rejected: malformed envelope");
    }
    assertPayload(envelope.args);
}

// Bound concurrent invokes: maxRequestTime is Infinity (confirm
// dialogs), so without a cap renderer script could pile up
// unbounded pending bridge work in main. 64 is far above the
// boot burst (~10 parallel) and panel traffic.
const MAX_INFLIGHT_INVOKES = 64;
let inflightInvokes = 0;

export async function dispatchInvoke(envelope: EdexEnvelope): Promise<unknown> {
    validateEnvelope(envelope);
    const handler = invokeHandlers.get(key(envelope.ns, envelope.method));
    if (!handler) {
        throw new Error(
            `RPC rejected: unknown method ${sanitizeRpcName(envelope.ns)}:${sanitizeRpcName(envelope.method)}`
        );
    }
    if (inflightInvokes >= MAX_INFLIGHT_INVOKES) {
        throw new Error("RPC rejected: too many in-flight invokes");
    }
    inflightInvokes++;
    try {
        return await handler(...envelope.args);
    } finally {
        inflightInvokes--;
    }
}

// Send (fire-and-forget) rate bound: invokes are capped by
// concurrency above, but sends had no bound at all — log spam
// or subscribe/setActive churn could flood main's CPU/log.
// Token buckets: 200/s overall (terminal Resize drags and boot
// bursts stay well under), 50/s for the log namespace. Excess
// is dropped, never queued; the warn is suppressed to one per
// 5s so the drop path cannot itself flood the log.
const SEND_RATE_PER_SEC = 200;
const LOG_SEND_RATE_PER_SEC = 50;
interface TokenBucket {
    tokens: number;
    updatedAt: number;
}
const sendBuckets = new Map<string, TokenBucket>();
let lastSendDropWarnAt = 0;

function takeSendToken(bucketKey: string, ratePerSec: number, now: number): boolean {
    let bucket = sendBuckets.get(bucketKey);
    if (!bucket) {
        bucket = { tokens: ratePerSec, updatedAt: now };
        sendBuckets.set(bucketKey, bucket);
    }
    bucket.tokens = Math.min(ratePerSec, bucket.tokens + ((now - bucket.updatedAt) / 1000) * ratePerSec);
    bucket.updatedAt = now;
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    return true;
}

export function dispatchSend(envelope: EdexEnvelope): boolean {
    validateEnvelope(envelope);
    const handler = sendHandlers.get(key(envelope.ns, envelope.method));
    if (!handler) {
        throw new Error(
            `RPC rejected: unknown method ${sanitizeRpcName(envelope.ns)}:${sanitizeRpcName(envelope.method)}`
        );
    }
    const now = Date.now();
    const withinRate =
        takeSendToken("*", SEND_RATE_PER_SEC, now) &&
        (envelope.ns !== "log" || takeSendToken("log", LOG_SEND_RATE_PER_SEC, now));
    if (!withinRate) {
        if (now - lastSendDropWarnAt >= 5000) {
            lastSendDropWarnAt = now;
            console.warn(
                `Bridge validation: send rate limit exceeded, dropping ${sanitizeRpcName(envelope.ns)}:${sanitizeRpcName(envelope.method)}`
            );
        }
        return false;
    }
    handler(...envelope.args);
    return true;
}

// Set once the window exists (createMainRPC does this); pushes
// before that are dropped, matching webContents.send to a window
// that is not there yet being a no-op for our callers.
let pushHandler: PushHandler | null = null;

export function setPushHandler(handler: PushHandler | null): void {
    pushHandler = handler;
}

export function pushToRenderer(channel: string, ...args: unknown[]): boolean {
    if (!pushHandler) return false;
    pushHandler(channel, args);
    return true;
}

// defineRPC is injected by boot (the only electrobun/main
// importer on this path) so this module stays loadable under
// plain Bun for unit tests.
export function createMainRPC(defineRPC: typeof BrowserView.defineRPC) {
    const rpc = defineRPC<AppRPC>({
        // Bridge calls can wait on confirmation dialogs and disk
        // I/O; Electrobun's 1s default would kill them.
        maxRequestTime: Infinity,
        handlers: {
            requests: {
                edexInvoke: (envelope) => dispatchInvoke(envelope),
            },
            messages: {
                edexSend: (envelope) => {
                    try {
                        dispatchSend(envelope);
                    } catch (err) {
                        console.warn(
                            `Bridge validation: ${(err as Error).message} ` +
                                `(${sanitizeRpcName(envelope?.ns)}:${sanitizeRpcName(envelope?.method)})`
                        );
                    }
                },
            },
        },
    });
    setPushHandler((channel, args) => {
        void rpc.send.edexPush({ channel, args });
    });
    return rpc;
}
