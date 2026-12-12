// Main-side MaxMind GeoIP reader, lazy-loaded; one load attempt
// per run. The database is downloaded from MaxMind with the
// user's own credentials by lib/geoDbDownload.js, only after the
// user explicitly opts in (geoIpLookup, default off, Phase 16);
// bridge/geo.js enforces that before this runs.
//
// Degradation contract: if the database cannot be provided (no
// credentials, download failure, expired copy deleted), lookup()
// resolves null (never rejects, never retries within the run) and
// isReady() settles true, so netstat/globe proceed without geo
// pins instead of waiting forever — the external-IP display must
// not be held hostage by GeoIP.
const path = require("path");
const { ensureGeoDb } = require("./geoDbDownload.js");

/**
 * @param {{ maxmindAccountId?: string, maxmindLicenseKey?: string }} settings
 */
async function loadReaderFromDisk(settings) {
    const { app } = require("electron");
    const maxmind = require("maxmind");
    const cacheDir = path.join(app.getPath("userData"), "geoIPcache");
    const dbPath = await ensureGeoDb(cacheDir, {
        accountId: settings && settings.maxmindAccountId,
        licenseKey: settings && settings.maxmindLicenseKey,
    });
    return maxmind.open(dbPath);
}

/**
 * One-attempt reader state machine, injectable for tests. The
 * settings snapshot from the first lookup/isReady call is what
 * the load uses; credential changes take effect next launch.
 * @param {(settings: any) => Promise<any>} loadReader
 * @returns {{ lookup: (ip: string, settings?: any) => Promise<any>, isReady: (settings?: any) => boolean }}
 */
function createGeoLookup(loadReader) {
    /** @type {Promise<any> | null} */
    let readerPromise = null;
    let settled = false;

    /** @param {any} settings */
    function getReader(settings) {
        if (!readerPromise) {
            readerPromise = loadReader(settings);
            // One attempt per run by design; log why it failed
            // instead of leaving geo silently dead. Error messages
            // from geoDbDownload never contain the license key.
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
     * @param {any} [settings]
     * @returns {Promise<any>} the MaxMind record, or null when the
     * database is unavailable or has no record for the IP
     */
    async function lookup(ip, settings) {
        let reader;
        try {
            reader = await getReader(settings);
        } catch {
            return null;
        }
        return reader.get(ip);
    }

    // Ready means "settled": loaded, or failed for this run.
    // Polling readiness also starts the one load attempt, so
    // netstat's readiness poll cannot wait on a load nobody
    // triggered.
    /** @param {any} [settings] */
    function isReady(settings) {
        getReader(settings);
        return settled;
    }

    return { lookup, isReady };
}

const defaultLookup = createGeoLookup(loadReaderFromDisk);

module.exports = { lookup: defaultLookup.lookup, isReady: defaultLookup.isReady, createGeoLookup };
