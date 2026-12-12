// Main-side MaxMind GeoIP reader, lazy-loaded; one download attempt
// per run, failures reject lookup() cleanly. See docs/history/.
const path = require("path");
const { app } = require("electron");

/** @type {Promise<any> | null} */
let readerPromise = null;
let ready = false;

async function loadReader() {
    // Phase 6: geolite2-redist 4 is ESM-only ("type": "module"), so it
    // cannot be require()d — dynamic import() is the README's own
    // pattern for CJS callers. maxmind 5 stays CJS (no "type" field).
    // v4 API changes vs v2: downloadDbs() takes an OPTIONS OBJECT
    // ({ path, dbList }) — the old bare path string would silently
    // fall back to ./node_modules/.../dbs — and open() takes the
    // download dir as its 3rd argument. dbList is pinned to City only:
    // the v4 default downloads ALL databases. open() also starts a
    // background auto-updater (new in v4); the reader is never closed
    // in this app, so it runs for the app lifetime.
    const geolite2 = await import("geolite2-redist");
    const maxmind = require("maxmind");
    const cacheDir = path.join(app.getPath("userData"), "geoIPcache");
    // Integrity: geolite2-redist 4's downloadDbs() verifies the
    // downloaded database against the mirror's sha384 checksum
    // (verifyChecksums in its dist/download-helpers.js) before
    // returning, so no extra checksum step is needed here (Phase 10a).
    await geolite2.downloadDbs({ path: cacheDir, dbList: [/** @type {any} */ ("GeoLite2-City")] });
    const reader = await geolite2.open(
        /** @type {any} */ ("GeoLite2-City"),
        (dbPath) => maxmind.open(dbPath),
        cacheDir
    );
    ready = true;
    return reader;
}

function getReader() {
    if (!readerPromise) readerPromise = loadReader();
    return readerPromise;
}

async function lookup(ip) {
    const reader = await getReader();
    return reader.get(ip);
}

function isReady() {
    return ready;
}

module.exports = { lookup, isReady };
