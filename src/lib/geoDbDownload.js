"use strict";

// GeoLite2-City database fetch, Node builtins only. This replaces the
// geolite2-redist package (whose got/tar/rimraf/glob chain cost ~8.6MB
// in the packaged ASAR to download one file) while keeping its exact
// contract: same redistribution mirror, same cache file, and the
// database is only trusted after its sha384 matches the mirror's
// published checksum. Update policy is unchanged: checked once when
// the reader first loads (launch), no background auto-updater; the
// geoIpLookup setting opts out before this is ever called. A failed
// checksum fetch with a usable local copy keeps the local copy
// (offline launches still get geo lookup); with no local copy the
// error propagates and lookup() rejects cleanly, as before.
//
// Trust limitation: the checksum and the tarball come from the
// same origin (the same GitHub repo), so the sha384 only proves
// the download matches what the mirror published — it detects
// corruption and a stale/inconsistent mirror, not a compromised
// mirror repo or account, which could publish a matching pair.
// The real trust root is TLS to GitHub plus that repo. Pinning a
// checksum in code would break database updates, so this is
// accepted and documented rather than fixed here.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { writeFileAtomic } = require("./atomicWrite.js");

const MIRROR_URL = "https://raw.githubusercontent.com/GitSquared/node-geolite2-redist/master/redist/";
const DB_NAME = "GeoLite2-City";
// The City tarball is ~30MB gzipped / ~70MB raw today; caps are far
// above that so a compromised or broken mirror cannot exhaust memory.
const MAX_TARBALL_BYTES = 256 * 1024 * 1024;
const MAX_DB_BYTES = 512 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 120000;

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
 * @returns {string} sha384 hex, the mirror's checksum format
 */
function sha384Hex(buffer) {
    return crypto.createHash("sha384").update(buffer).digest("hex");
}

/**
 * Ensure `<cacheDir>/GeoLite2-City.mmdb` exists and matches the
 * mirror's sha384, downloading it if missing or stale. The new
 * database is checksum-verified in memory and renamed into place, so
 * a corrupt download never replaces a working copy.
 * @param {string} cacheDir
 * @param {{ fetchImpl?: typeof fetch, mirrorUrl?: string }} [opts] injectable for tests
 * @returns {Promise<string>} path to the database file
 */
async function ensureGeoDb(cacheDir, opts = {}) {
    const fetchImpl = opts.fetchImpl || fetch;
    const mirrorUrl = opts.mirrorUrl || MIRROR_URL;
    const dbPath = path.join(cacheDir, `${DB_NAME}.mmdb`);
    const local = await fs.promises.readFile(dbPath).catch(() => null);

    let remoteChecksum;
    try {
        const response = await fetchImpl(`${mirrorUrl}${DB_NAME}.mmdb.sha384`, {
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`geo DB checksum fetch failed: HTTP ${response.status}`);
        remoteChecksum = (await response.text()).trim().toLowerCase();
    } catch (err) {
        if (local) return dbPath; // offline with a cached DB: keep using it
        throw err;
    }
    if (!/^[0-9a-f]{96}$/.test(remoteChecksum)) {
        if (local) return dbPath;
        throw new Error("geo DB checksum from mirror is malformed");
    }
    if (local && sha384Hex(local) === remoteChecksum) return dbPath;

    const response = await fetchImpl(`${mirrorUrl}${DB_NAME}.tar.gz`, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`geo DB download failed: HTTP ${response.status}`);
    const tarGz = Buffer.from(await response.arrayBuffer());
    if (tarGz.length > MAX_TARBALL_BYTES) throw new Error("geo DB tarball larger than sanity cap");
    const db = extractFileFromTarGz(tarGz, `${DB_NAME}.mmdb`);
    if (sha384Hex(db) !== remoteChecksum) {
        throw new Error("geo DB checksum mismatch after download; keeping previous copy");
    }
    await fs.promises.mkdir(cacheDir, { recursive: true });
    // Temp + fdatasync + rename: a crash mid-write never leaves a
    // truncated database where the reader expects a valid one.
    await writeFileAtomic(dbPath, db);
    return dbPath;
}

module.exports = { ensureGeoDb, extractFileFromTarGz, sha384Hex, DB_NAME, MIRROR_URL };
