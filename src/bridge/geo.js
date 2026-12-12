// Geo namespace of the window.edex bridge: MaxMind location
// lookup with settings opt-out.
const geoLookup = require("../lib/geoLookup.js");
const { isPublicIp } = require("../lib/ipAddress.js");

function registerGeo(ctx) {
    const { ipc, handle, readSettingsSync } = ctx;
    // geo: the MaxMind reader lives in lib/geoLookup.js (main side). The
    // lookup returns the record's location (or null), exactly what the
    // renderer consumed via `lookup.get(ip).location` (§2.12).
    handle(ipc, "edex:geo:lookup", async (e, ip) => {
        // GeoIP opt-out: no lookup, and crucially no
        // database download, when disabled in settings.
        if (readSettingsSync().geoIpLookup === false) return null;
        // IPv4 and IPv6 both occur (the external-IP service returns
        // whichever family the connection used). Private/invalid input
        // has no MaxMind record: return null quietly instead of rejecting
        // — netstat polls this and a rejection spammed the log every
        // cycle on a real machine.
        if (!isPublicIp(ip)) return null;
        // lookup() resolves null when the database is unavailable
        // (mirror down, no cache): geo degrades to no pins.
        const record = await geoLookup.lookup(ip);
        return record && record.location ? record.location : null;
    });
    // When GeoIP is disabled, report "ready" so netstat does not wait
    // forever for a database that will never load (lookup returns
    // null) — and never start the download. isReady() likewise
    // settles true after a failed load, so a dead mirror cannot
    // stall netstat either.
    handle(ipc, "edex:geo:ready", () => readSettingsSync().geoIpLookup === false || geoLookup.isReady());
}

module.exports = { registerGeo };
