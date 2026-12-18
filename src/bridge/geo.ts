// Geo namespace of the window.edex bridge: MaxMind location
// lookup, explicit opt-in only. GeoIP runs only when
// geoIpLookup is true AND the user configured their own MaxMind
// account ID + license key; the database is downloaded from
// MaxMind directly, never redistributed by this fork. In every
// other state lookup returns null and ready reports true, so
// netstat/globe degrade to no pins and nothing is downloaded.
import * as path from "node:path";
import * as geoLookup from "../lib/geoLookup.js";
import { pruneExpiredGeoDb } from "../lib/geoDbDownload.js";
import { isPublicIp } from "../lib/ipAddress.js";
import { invoke } from "./context.js";
import type { BridgeContext } from "./context.js";

export function registerGeoBridge(ctx: BridgeContext): void {
    const { readSettingsSync, log: signale } = ctx;
    const { userDataDir } = ctx.paths;
    let warnedNoCredentials = false;
    let pruned = false;

    // One-time per run: a cached copy past the EULA 30-day window
    // (or left by the old mirror path, age unknown) is deleted
    // when GeoIP cannot refresh it.
    function pruneOnce() {
        if (pruned) return;
        pruned = true;
        pruneExpiredGeoDb(path.join(userDataDir, "geoIPcache")).catch(() => {});
    }

    // Returns the settings when GeoIP may run, else null.
    function geoSettings() {
        const settings = readSettingsSync();
        if (settings.geoIpLookup !== true) {
            pruneOnce();
            return null;
        }
        if (!settings.maxmindAccountId || !settings.maxmindLicenseKey) {
            // Enabled (possibly carried over from an older
            // settings file) but no credentials: hint once, never
            // download, never keep an expired copy.
            if (!warnedNoCredentials) {
                warnedNoCredentials = true;
                signale.warn(
                    "GeoIP is enabled but no MaxMind account ID / license key is configured. " +
                        "Add them in Settings (geoIpLookup) or disable GeoIP; no database will be downloaded."
                );
            }
            pruneOnce();
            return null;
        }
        return settings;
    }

    invoke("geo", "lookup", async (ip) => {
        const settings = geoSettings();
        if (!settings) return null;
        // IPv4 and IPv6 both occur (the external-IP service returns
        // whichever family the connection used). Private/invalid input
        // has no MaxMind record: return null quietly instead of rejecting
        // — netstat polls this and a rejection spammed the log every
        // cycle on a real machine.
        if (typeof ip !== "string" || !isPublicIp(ip)) return null;
        // lookup() resolves null when the database is unavailable
        // (download failed, expired copy deleted): no pins.
        const record = (await geoLookup.lookup(ip, { ...settings, userDataDir })) as { location?: unknown } | null;
        return record && record.location ? record.location : null;
    });
    // When GeoIP cannot run, report "ready" so netstat does not wait
    // forever for a database that will never load. isReady() likewise
    // settles true after a failed load.
    invoke("geo", "ready", () => {
        const settings = geoSettings();
        return !settings || geoLookup.isReady({ ...settings, userDataDir });
    });
}

export const registerGeo = registerGeoBridge;
