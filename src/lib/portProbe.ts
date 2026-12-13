// Terminal port availability (Phase 12a): settings.port taken by
// another process used to leave a silently dead terminal (the ws
// server logged EADDRINUSE, the shell ran unreachable). Probe before
// spawning and fall back to the next free port; the renderer learns
// the actual port through getAppInfo, settings.json is not rewritten.
import * as net from "node:net";

// Injection point: only the server surface the probe touches.
export interface PortProbeNet {
    createServer(): {
        once(event: "error", listener: () => void): unknown;
        listen(port: number, host: string, callback: () => void): unknown;
        close(callback: () => void): unknown;
    };
}

export function isPortFree(port: number, host = "127.0.0.1", netImpl: PortProbeNet = net): Promise<boolean> {
    return new Promise((resolve) => {
        const server = netImpl.createServer();
        server.once("error", () => resolve(false));
        server.listen(port, host, () => {
            server.close(() => resolve(true));
        });
    });
}

// First free port at or after `start`, scanning at most `attempts`
// ports. Returns null when the whole range is busy.
export async function findFreePort(
    start: number,
    opts: { attempts?: number; probe?: (port: number) => Promise<boolean> } = {}
): Promise<number | null> {
    const attempts = opts.attempts ?? 100;
    const probe = opts.probe ?? ((port) => isPortFree(port));
    for (let i = 0; i < attempts; i++) {
        const port = start + i;
        if (port > 65535) return null;
        if (await probe(port)) return port;
    }
    return null;
}

// Whether err is a bind conflict worth retrying on the next port
// (the probe->bind TOCTOU window: another process can take the
// probed port before the terminal server binds it).
export function isBindConflict(err: unknown): boolean {
    return !!err && typeof err === "object" && (err as NodeJS.ErrnoException).code === "EADDRINUSE";
}

// Run attempt(port) for each candidate port until one succeeds.
// Only bind conflicts advance to the next port; any other failure
// propagates immediately (retrying a broken shell spawn on ten
// ports helps nobody). Exhaustion returns port/value null with the
// last bind error, so the caller can fail with guidance.
export async function attemptPorts<T>(
    ports: number[],
    attempt: (port: number) => Promise<T>
): Promise<{ port: number; value: T; error: null } | { port: null; value: null; error: Error | null }> {
    let lastError: Error | null = null;
    for (const port of ports) {
        try {
            return { port, value: await attempt(port), error: null };
        } catch (err) {
            if (!isBindConflict(err)) throw err;
            lastError = err as Error;
        }
    }
    return { port: null, value: null, error: lastError };
}
