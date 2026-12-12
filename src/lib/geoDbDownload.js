"use strict";

// GeoLite2-City database fetch from MaxMind directly, Node builtins
// only (Phase 16). The fork does not redistribute the database:
// redistributing GeoLite data requires a MaxMind Commercial
// Redistribution License, so each user downloads it with their own
// MaxMind account ID + license key after explicitly opting in
// (geoIpLookup, default off). The former path — downloading from
// the upstream author's node-geolite2-redist mirror with no EULA
// flow — is removed.
//
// Lifecycle (GeoLite EULA): attribution is shown in README,
// THIRD-PARTY-NOTICES.md and the settings editor; the database is
// refreshed at most once a day (checked when the reader loads);
// a copy older than 30 days that cannot be refreshed is deleted
// and lookup disables itself rather than keeping stale data; a
// cached copy with no recorded download date (e.g. left by the old
// mirror path) is treated as expired. Deleting the license key in
// settings deletes the database (bridge/settings.js).
//
// Integrity: the tarball's sha256 is fetched from MaxMind's
// .sha256 endpoint (same origin, so this detects corruption, not
// a compromised MaxMind) and verified before the atomic rename,
// so a corrupt download never replaces a working copy. Downloads
// are size-capped while streaming: the cap aborts the transfer
// instead of buffering an unbounded body first.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { writeFileAtomic } = require("./atomicWrite.js");

const DB_NAME = "GeoLite2-City";
// MaxMind documented permalink; basic auth accountId:licenseKey.
// suffix=tar.gz.sha256 returns "<sha256>  GeoLite2-City.tar.gz".
const MAXMIND_DOWNLOAD_URL = `https://download.maxmind.com/geoip/databases/${DB_NAME}/download`;
// The City tarball is ~30MB gzipped / ~70MB raw today; caps are far
// above that so a broken or hostile endpoint cannot exhaust memory.
const MAX_TARBALL_BYTES = 256 * 1024 * 1024;
const MAX_DB_BYTES = 512 * 1024 * 1024;
const MAX_CHECKSUM_BYTES = 4096;
const FETCH_TIMEOUT_MS = 120000;
const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MAX_DB_AGE_MS = 30 * REFRESH_INTERVAL_MS;

/**
 * Extract one regular file (matched by basename) from a .tar.gz
 * buffer. Only the entry we asked for is materialized; every other
 * entry is skipped by size, so archive paths never reach the disk.
 * Handles ustar prefix fields, pax `path=` overrides and GNU long
 * names — the three ways a tar writer can spell a long path.
 * @param {Buffer} tarGz
 * @param {string} wantedBasename
 * @returns {Buffer}
 */
function extractFileFromTarGz(tarGz, wantedBasename) {
    const tar = zlib.gunzipSync(tarGz, { maxOutputLength: MAX_DB_BYTES + 1024 * 1024 });
    let offset = 0;
    /** @type {string | null} */
    let longName = null;
    while (offset + 512 <= tar.length) {
        const header = tar.subarray(offset, offset + 512);
        if (header.every((byte) => byte === 0)) break; // end-of-archive blocks
        const size = parseTarSize(header);
        const type = String.fromCharCode(header[156]);
        const dataStart = offset + 512;
        const data = tar.subarray(dataStart, dataStart + size);
        if (data.length < size) throw new Error("geo DB tarball truncated");
        offset = dataStart + Math.ceil(size / 512) * 512;
        if (type === "L") {
            longName = data.toString("utf8").replace(/\0.*$/s, "");
            continue;
        }
        if (type === "x") {
            const pax = data.toString("utf8");
            const match = pax.match(/ path=([^\n]+)\n/);
            if (match) longName = match[1];
            continue;
        }
        const name = longName || tarEntryName(header);
        longName = null;
        if ((type === "0" || type === "\0") && path.posix.basename(name) === wantedBasename) {
            if (size > MAX_DB_BYTES) throw new Error("geo DB larger than sanity cap");
            return Buffer.from(data);
        }
    }
    throw new Error(`geo DB tarball has no ${wantedBasename} entry`);
}

/**
 * @param {Buffer} header 512-byte tar header block
 * @returns {number}
 */
function parseTarSize(header) {
    // GNU base-256 size encoding sets the high bit of the first byte.
    if (header[124] & 0x80) {
        let size = header[124] & 0x7f;
        for (let i = 125; i < 136; i++) size = size * 256 + header[i];
        return size;
    }
    const octal = header.subarray(124, 136).toString("ascii").replace(/[\0 ]/g, "");
    const size = octal === "" ? 0 : parseInt(octal, 8);
    if (!Number.isFinite(size) || size < 0) throw new Error("geo DB tarball has a corrupt size field");
    return size;
}

/**
 * @param {Buffer} header 512-byte tar header block
 * @returns {string}
 */
function tarEntryName(header) {
    const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/s, "");
    const prefix = header.subarray(345, 500).toString("utf8").replace(/\0.*$/s, "");
    return prefix ? `${prefix}/${name}` : name;
}

/**
 * @param {Buffer} buffer
 * @returns {string} sha256 hex
 */
function sha256Hex(buffer) {
    return crypto.createHash("sha256").update(buffer).digest("hex");
}

/** @param {string} cacheDir */
function dbPathFor(cacheDir) {
    return path.join(cacheDir, `${DB_NAME}.mmdb`);
}

/** @param {string} cacheDir */
function metaPathFor(cacheDir) {
    return path.join(cacheDir, `${DB_NAME}.meta.json`);
}

/**
 * Download bookkeeping: when the DB was fetched and when a refresh
 * was last checked. Missing/corrupt meta means "age unknown",
 * which the EULA lifecycle treats as expired.
 * @param {string} cacheDir
 * @returns {Promise<{ downloadedAt: number, lastCheckedAt: number } | null>}
 */
async function readMeta(cacheDir) {
    try {
        const parsed = JSON.parse(await fs.promises.readFile(metaPathFor(cacheDir), "utf8"));
        if (typeof parsed.downloadedAt !== "number" || !Number.isFinite(parsed.downloadedAt)) return null;
        return {
            downloadedAt: parsed.downloadedAt,
            lastCheckedAt: typeof parsed.lastCheckedAt === "number" ? parsed.lastCheckedAt : parsed.downloadedAt,
        };
    } catch {
        return null;
    }
}

/**
 * @param {string} cacheDir
 * @param {{ downloadedAt: number, lastCheckedAt: number }} meta
 */
async function writeMeta(cacheDir, meta) {
    await fs.promises.mkdir(cacheDir, { recursive: true });
    await writeFileAtomic(metaPathFor(cacheDir), Buffer.from(JSON.stringify(meta)));
}

/**
 * Delete the cached database and its metadata. Used when the
 * license key is removed and when a stale copy cannot refresh.
 * @param {string} cacheDir
 */
async function deleteGeoDb(cacheDir) {
    await fs.promises.rm(dbPathFor(cacheDir), { force: true });
    await fs.promises.rm(metaPathFor(cacheDir), { force: true });
}

/**
 * Read a response body with a hard cap enforced while streaming:
 * exceeding the cap cancels the transfer instead of buffering the
 * whole body first. Falls back to arrayBuffer() for fetch
 * implementations without a web-stream body (tests).
 * @param {any} response
 * @param {number} maxBytes
 * @returns {Promise<Buffer>}
 */
async function readBodyCapped(response, maxBytes) {
    const declared = Number(response.headers?.get?.("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) {
        throw new Error("geo DB download larger than sanity cap");
    }
    if (!response.body || typeof response.body.getReader !== "function") {
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length > maxBytes) throw new Error("geo DB download larger than sanity cap");
        return buffer;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error("geo DB download larger than sanity cap");
        }
        chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, total);
}

/**
 * @param {string} accountId
 * @param {string} licenseKey
 * @returns {string} Authorization header value; never log this.
 */
function basicAuth(accountId, licenseKey) {
    return `Basic ${Buffer.from(`${accountId}:${licenseKey}`, "utf8").toString("base64")}`;
}

/**
 * Ensure a fresh-enough GeoLite2-City database exists in cacheDir,
 * downloading it from MaxMind with the user's own credentials when
 * missing or due a refresh (at most once a day). Throws when no
 * usable database can be provided: no credentials, download
 * failure with no copy, or a copy older than 30 days whose refresh
 * failed (that copy is deleted first, per the EULA lifecycle).
 * @param {string} cacheDir
 * @param {{ accountId?: string, licenseKey?: string, fetchImpl?: typeof fetch, downloadUrl?: string, now?: number }} [opts]
 * @returns {Promise<string>} path to the database file
 */
async function ensureGeoDb(cacheDir, opts = {}) {
    const fetchImpl = opts.fetchImpl || fetch;
    const downloadUrl = opts.downloadUrl || MAXMIND_DOWNLOAD_URL;
    const now = opts.now ?? Date.now();
    const dbPath = dbPathFor(cacheDir);
    const hasDb = await fs.promises
        .stat(dbPath)
        .then((stat) => stat.isFile())
        .catch(() => false);
    const meta = hasDb ? await readMeta(cacheDir) : null;
    const ageMs = meta ? now - meta.downloadedAt : Infinity;

    if (!opts.accountId || !opts.licenseKey) {
        // No credentials: never download, and never silently keep
        // using a copy we cannot refresh (legacy mirror copies
        // have no meta and count as expired).
        if (hasDb && ageMs > MAX_DB_AGE_MS) await deleteGeoDb(cacheDir);
        throw new Error(
            "GeoIP is enabled but no MaxMind account ID / license key is configured; " +
                "add them in Settings (geoIpLookup) or disable GeoIP"
        );
    }

    if (hasDb && meta && now - meta.lastCheckedAt < REFRESH_INTERVAL_MS && ageMs <= MAX_DB_AGE_MS) {
        return dbPath; // checked within a day and not expired
    }

    const headers = { Authorization: basicAuth(opts.accountId, opts.licenseKey) };
    try {
        const checksumResponse = await fetchImpl(`${downloadUrl}?suffix=tar.gz.sha256`, {
            headers,
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!checksumResponse.ok) {
            throw new Error(`geo DB checksum fetch failed: HTTP ${checksumResponse.status}`);
        }
        const checksumText = (await readBodyCapped(checksumResponse, MAX_CHECKSUM_BYTES)).toString("utf8");
        const remoteChecksum = (checksumText.trim().split(/\s+/)[0] || "").toLowerCase();
        if (!/^[0-9a-f]{64}$/.test(remoteChecksum)) throw new Error("geo DB checksum from MaxMind is malformed");

        const response = await fetchImpl(`${downloadUrl}?suffix=tar.gz`, {
            headers,
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`geo DB download failed: HTTP ${response.status}`);
        const tarGz = await readBodyCapped(response, MAX_TARBALL_BYTES);
        if (sha256Hex(tarGz) !== remoteChecksum) {
            throw new Error("geo DB checksum mismatch after download; keeping previous copy");
        }
        const db = extractFileFromTarGz(tarGz, `${DB_NAME}.mmdb`);
        await fs.promises.mkdir(cacheDir, { recursive: true });
        // Temp + fdatasync + rename: a crash mid-write never leaves a
        // truncated database where the reader expects a valid one.
        await writeFileAtomic(dbPath, db);
        await writeMeta(cacheDir, { downloadedAt: now, lastCheckedAt: now });
        return dbPath;
    } catch (err) {
        if (hasDb && ageMs <= MAX_DB_AGE_MS) {
            // Refresh failed but the copy is within its 30 days:
            // keep using it, and do not retry until tomorrow.
            if (meta) await writeMeta(cacheDir, { downloadedAt: meta.downloadedAt, lastCheckedAt: now });
            return dbPath;
        }
        if (hasDb) await deleteGeoDb(cacheDir); // expired and unrefreshable
        throw err;
    }
}

/**
 * Delete a cached copy that is past the 30-day EULA window (or of
 * unknown age, e.g. left by the old mirror path). Called when
 * GeoIP cannot refresh: disabled, or enabled without credentials.
 * @param {string} cacheDir
 * @param {number} [now]
 * @returns {Promise<boolean>} true when a copy was deleted
 */
async function pruneExpiredGeoDb(cacheDir, now = Date.now()) {
    const hasDb = await fs.promises
        .stat(dbPathFor(cacheDir))
        .then((stat) => stat.isFile())
        .catch(() => false);
    if (!hasDb) return false;
    const meta = await readMeta(cacheDir);
    if (meta && now - meta.downloadedAt <= MAX_DB_AGE_MS) return false;
    await deleteGeoDb(cacheDir);
    return true;
}

module.exports = {
    ensureGeoDb,
    deleteGeoDb,
    pruneExpiredGeoDb,
    extractFileFromTarGz,
    readBodyCapped,
    sha256Hex,
    DB_NAME,
    MAXMIND_DOWNLOAD_URL,
    MAX_DB_AGE_MS,
    REFRESH_INTERVAL_MS,
};
