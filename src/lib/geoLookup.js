// Main-side MaxMind GeoIP reader, lazy-loaded; one download attempt
// per run. The database file is fetched checksum-verified by
// lib/geoDbDownload.js (Node builtins, same mirror/cache as the
// former geolite2-redist dependency, no background auto-updater —
// updates are checked only when the reader first loads, and the
// geoIpLookup setting opts out in bridge/geo.js before this runs).
//
// Degradation contract: if the mirror is unreachable and no cached
// database exists, lookup() resolves null (never rejects, never
// retries the download within the run) and isReady() settles true,
// so netstat/globe proceed without geo pins instead of waiting
// forever on a database that will never arrive — the external-IP
// display must not be held hostage by the GeoIP mirror.
const path = require("path");
const { ensureGeoDb } = require("./geoDbDownload.js");

async function loadReaderFromDisk() {
    const { app } = require("electron");
    const maxmind = require("maxmind");
    const cacheDir = path.join(app.getPath("userData"), "geoIPcache");
    const dbPath = await ensureGeoDb(cacheDir);
    return maxmind.open(dbPath);
}

/**
 * One-attempt reader state machine, injectable for tests.
 * @param {() => Promise<any>} loadReader
 * @returns {{ lookup: (ip: string) => Promise<any>, isReady: () => boolean }}
 */
function createGeoLookup(loadReader) {
    /** @type {Promise<any> | null} */
    let readerPromise = null;
    let settled = false;

    function getReader() {
        if (!readerPromise) {
            readerPromise = loadReader();
            // One attempt per run by design; log why it failed
            // instead of leaving geo silently dead.
            readerPromise.then(
                () => {
                    settled = true;
                },
                (err) => {
                    settled = true;
                    console.warn("GeoIP database load failed:", err && err.message);
                }
            );
        }
        return readerPromise;
    }

    /**
     * @param {string} ip
     * @returns {Promise<any>} the MaxMind record, or null when the
     * database is unavailable or has no record for the IP
     */
    async function lookup(ip) {
        let reader;
        try {
            reader = await getReader();
        } catch {
            return null;
        }
        return reader.get(ip);
    }

    // Ready means "settled": loaded, or failed for this run.
    // Polling readiness also starts the one load attempt, so
    // netstat's readiness poll cannot wait on a load nobody
    // triggered.
    function isReady() {
        getReader();
        return settled;
    }

    return { lookup, isReady };
}

const defaultLookup = createGeoLookup(loadReaderFromDisk);

module.exports = { lookup: defaultLookup.lookup, isReady: defaultLookup.isReady, createGeoLookup };
