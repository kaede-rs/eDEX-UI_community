// Loopback side channel for fs.readFileBytes: Electrobun RPC is
// JSON-only (32MiB cap), but the PDF reader needs up to 256MiB of
// raw bytes. The bridge handler validates capability + size cap,
// then registers the path here and returns an opaque marker; the
// renderer adapter fetches the URL once and hands pdf.js a
// Uint8Array, preserving the old bridge contract.
//
// Security: loopback-only bind, random port, per-launch token in
// the query string, 256-bit single-use id, 60s expiry. The file
// identity (dev+ino) recorded at registration is re-checked at
// serve time, so a path swapped for a symlink/other file after
// the capability check cannot redirect the serve. CORS reflects
// only a views:// origin (the app page), never "*": a local web
// page that somehow learns a URL still cannot read the response.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

export interface FileBytesMarker {
    __edexBytesUrl: string;
    byteLength: number;
}

export interface FileIdentity {
    dev: number;
    ino: number;
}

interface PendingFile {
    path: string;
    maxBytes: number;
    expiresAt: number;
    identity: FileIdentity;
}

const pending = new Map<string, PendingFile>();

// Media preview (img/audio/video in the filesystem modal): under
// Electron the renderer used the absolute fs path as src on the
// file:// page; on views:// that resolves inside the bundle.
// Unlike readFileBytes this is multi-fetch (media elements probe,
// seek and re-request), so entries live longer and support Range.
// The bridge handler does the same capability check as
// readFileBytes and restricts content types to image/audio/video.
interface MediaFile {
    path: string;
    contentType: string;
    expiresAt: number;
    identity: FileIdentity;
}

const media = new Map<string, MediaFile>();
const MEDIA_TTL_MS = 30 * 60_000;
let server: ReturnType<typeof Bun.serve> | null = null;
let token = "";
// User fonts dir served under /fonts/<token>/<name>: under
// Electron the renderer loaded FontFaces from the absolute
// fontsDir path on the file:// page; on views:// that path
// resolves inside the bundle and 404s. getPaths hands the
// renderer this base URL as fontsDir instead (its only use is
// building font URLs).
let fontsDir = "";

function tokenMatches(candidate: string | null): boolean {
    if (!candidate || candidate.length !== token.length) return false;
    return crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(token));
}

// CORS for the app page only: reflect a views:// Origin, omit
// the header otherwise (media elements in no-cors mode and the
// token check are unaffected; fetch/font loads from the app page
// keep working, other origins cannot read responses).
function corsHeaders(req: Request): Record<string, string> {
    const origin = req.headers.get("origin");
    if (origin && origin.startsWith("views://")) {
        return { "access-control-allow-origin": origin, vary: "Origin" };
    }
    return {};
}

function identityMatches(stat: fs.Stats, identity: FileIdentity): boolean {
    return stat.dev === identity.dev && stat.ino === identity.ino;
}

function ensureServer(): number {
    if (server) {
        // TCP server (port: 0 below), never a unix socket, so
        // port is always bound; narrow for the type.
        if (server.port === undefined) throw new Error("file bytes server has no port");
        return server.port;
    }
    token = crypto.randomBytes(32).toString("hex");
    server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        async fetch(req) {
            const url = new URL(req.url);
            const fontMatch = /^\/fonts\/([0-9a-f]{64})\/([A-Za-z0-9._-]+\.woff2)$/.exec(url.pathname);
            if (fontMatch) {
                if (!tokenMatches(fontMatch[1] as string) || !fontsDir) {
                    return new Response("not found", { status: 404 });
                }
                const fontPath = path.join(fontsDir, fontMatch[2] as string);
                // A symlink swapped into the fonts dir must not
                // serve files outside it.
                const real = await fs.promises.realpath(fontPath).catch(() => null);
                const realDir = await fs.promises.realpath(fontsDir).catch(() => null);
                if (!real || !realDir || path.dirname(real) !== realDir) {
                    return new Response("not found", { status: 404 });
                }
                const stat = await fs.promises.stat(real).catch(() => null);
                if (!stat || !stat.isFile()) return new Response("not found", { status: 404 });
                return new Response(Bun.file(real), {
                    headers: {
                        "content-type": "font/woff2",
                        "content-length": String(stat.size),
                        ...corsHeaders(req),
                    },
                });
            }
            const mediaMatch = /^\/media\/([0-9a-f]{64})$/.exec(url.pathname);
            if (mediaMatch) {
                if (!tokenMatches(url.searchParams.get("t"))) {
                    return new Response("not found", { status: 404 });
                }
                const entry = media.get(mediaMatch[1] as string);
                if (!entry || entry.expiresAt < Date.now()) {
                    media.delete(mediaMatch[1] as string);
                    return new Response("gone", { status: 410 });
                }
                const stat = await fs.promises.stat(entry.path).catch(() => null);
                if (!stat || !stat.isFile() || !identityMatches(stat, entry.identity)) {
                    return new Response("gone", { status: 410 });
                }
                // Sliding expiry: a long video paused past the TTL
                // must still seek/resume; each successful fetch
                // renews the entry.
                entry.expiresAt = Date.now() + MEDIA_TTL_MS;
                const headers: Record<string, string> = {
                    "content-type": entry.contentType,
                    "accept-ranges": "bytes",
                    ...corsHeaders(req),
                };
                const range = req.headers.get("range");
                const rangeMatch = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
                if (rangeMatch && (rangeMatch[1] !== "" || rangeMatch[2] !== "")) {
                    let start: number;
                    let end: number;
                    if (rangeMatch[1] === "") {
                        // Suffix range: last N bytes.
                        const suffix = Number(rangeMatch[2]);
                        start = Math.max(0, stat.size - suffix);
                        end = stat.size - 1;
                    } else {
                        start = Number(rangeMatch[1]);
                        end = rangeMatch[2] === "" ? stat.size - 1 : Math.min(Number(rangeMatch[2]), stat.size - 1);
                    }
                    if (start > end || start >= stat.size) {
                        return new Response("range not satisfiable", {
                            status: 416,
                            headers: { "content-range": `bytes */${stat.size}` },
                        });
                    }
                    headers["content-range"] = `bytes ${start}-${end}/${stat.size}`;
                    headers["content-length"] = String(end - start + 1);
                    return new Response(Bun.file(entry.path).slice(start, end + 1), {
                        status: 206,
                        headers,
                    });
                }
                headers["content-length"] = String(stat.size);
                return new Response(Bun.file(entry.path), { headers });
            }
            const match = /^\/bytes\/([0-9a-f]{64})$/.exec(url.pathname);
            if (!match || !tokenMatches(url.searchParams.get("t"))) {
                return new Response("not found", { status: 404 });
            }
            const entry = pending.get(match[1] as string);
            // Single-use: consume even on failure.
            pending.delete(match[1] as string);
            if (!entry || entry.expiresAt < Date.now()) {
                return new Response("gone", { status: 410 });
            }
            const stat = await fs.promises.stat(entry.path).catch(() => null);
            if (!stat || !stat.isFile() || stat.size > entry.maxBytes || !identityMatches(stat, entry.identity)) {
                return new Response("gone", { status: 410 });
            }
            return new Response(Bun.file(entry.path), {
                headers: {
                    "content-type": "application/octet-stream",
                    "content-length": String(stat.size),
                    ...corsHeaders(req),
                },
            });
        },
    });
    if (server.port === undefined) throw new Error("file bytes server has no port");
    return server.port;
}

// Register a validated file for one fetch. byteLength is the
// size the handler already stat-checked.
export function registerFileBytes(
    path: string,
    byteLength: number,
    maxBytes: number,
    identity: FileIdentity
): FileBytesMarker {
    const port = ensureServer();
    const now = Date.now();
    for (const [id, entry] of pending) {
        if (entry.expiresAt < now) pending.delete(id);
    }
    const id = crypto.randomBytes(32).toString("hex");
    pending.set(id, { path, maxBytes, expiresAt: now + 60_000, identity });
    return {
        __edexBytesUrl: `http://127.0.0.1:${port}/bytes/${id}?t=${token}`,
        byteLength,
    };
}

// Register a validated media file for repeated fetches (preview
// modal lifetime). Returns the URL to use as img/audio/video src.
export function registerMediaFile(path: string, contentType: string, identity: FileIdentity): string {
    const port = ensureServer();
    const now = Date.now();
    for (const [id, entry] of media) {
        if (entry.expiresAt < now) media.delete(id);
    }
    const id = crypto.randomBytes(32).toString("hex");
    media.set(id, { path, contentType, expiresAt: now + MEDIA_TTL_MS, identity });
    return `http://127.0.0.1:${port}/media/${id}?t=${token}`;
}

// Base URL the renderer appends "/<font_name>.woff2" to.
export function fontsBaseUrl(dir: string): string {
    fontsDir = dir;
    const port = ensureServer();
    return `http://127.0.0.1:${port}/fonts/${token}`;
}
