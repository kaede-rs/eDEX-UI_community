// Main-side MaxMind GeoIP reader (geolite2-redist + maxmind), lazy-loaded.
// Formerly owned by the renderer (classes/netstat.class.js); moved to main
// in Phase 5a so the sandboxed renderer never touches the filesystem or
// downloads the database. One download attempt per app run, matching the
// old renderer's single attempt: a failed load stays failed until restart
// (the old code left the failure as an unhandled rejection in the
// renderer; here it is recorded and lookup() rejects cleanly instead).
const path = require("path");
const { app } = require("electron");

let readerPromise = null;
let ready = false;

async function loadReader() {
    const geolite2 = require("geolite2-redist");
    const maxmind = require("maxmind");
    await geolite2.downloadDbs(path.join(app.getPath("userData"), "geoIPcache"));
    const reader = await geolite2.open("GeoLite2-City", (dbPath) => maxmind.open(dbPath));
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
