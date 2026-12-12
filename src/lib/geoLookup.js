// Main-side MaxMind GeoIP reader, lazy-loaded; one download attempt
// per run, failures reject lookup() cleanly. The database file is
// fetched checksum-verified by lib/geoDbDownload.js (Node builtins,
// same mirror/cache as the former geolite2-redist dependency, no
// background auto-updater — updates are checked only when the reader
// first loads, and the geoIpLookup setting opts out in bridge/geo.js
// before this runs).
const path = require("path");
const { app } = require("electron");
const { ensureGeoDb } = require("./geoDbDownload.js");

/** @type {Promise<any> | null} */
let readerPromise = null;
let ready = false;

async function loadReader() {
    const maxmind = require("maxmind");
    const cacheDir = path.join(app.getPath("userData"), "geoIPcache");
    const dbPath = await ensureGeoDb(cacheDir);
    const reader = await maxmind.open(dbPath);
    ready = true;
    return reader;
}

function getReader() {
    if (!readerPromise) {
        readerPromise = loadReader();
        // One attempt per run by design; log why it failed instead of
        // leaving geo silently dead (bridge turns it into null).
        readerPromise.catch((err) => console.warn("GeoIP database load failed:", err && err.message));
    }
    return readerPromise;
}

/**
 * @param {string} ip
 * @returns {Promise<any>}
 */
async function lookup(ip) {
    const reader = await getReader();
    return reader.get(ip);
}

function isReady() {
    return ready;
}

module.exports = { lookup, isReady };
