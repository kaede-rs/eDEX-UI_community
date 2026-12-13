// Default settings (extracted from _boot.js for unit tests).
import * as os from "node:os";

export interface DefaultSettings {
    shell: string;
    shellArgs: string;
    cwd: string;
    keyboard: string;
    theme: string;
    termFontSize: number;
    audio: boolean;
    audioVolume: number;
    disableFeedbackAudio: boolean;
    clockHours: number;
    pingAddr: string;
    port: number;
    nointro: boolean;
    nocursor: boolean;
    forceFullscreen: boolean;
    allowWindowed: boolean;
    excludeThreadsFromToplist: boolean;
    hideDotfiles: boolean;
    fsListView: boolean;
    experimentalGlobeFeatures: boolean;
    experimentalFeatures: boolean;
    externalIpLookup: boolean;
    geoIpLookup: boolean;
    maxmindAccountId: string;
    maxmindLicenseKey: string;
}

export function defaultSettings(homeDir: string = os.homedir(), platform: string = process.platform): DefaultSettings {
    return {
        shell: platform === "win32" ? "powershell.exe" : "bash",
        shellArgs: "",
        // Phase 8: start in the home directory, not the config dir
        // (upstream default). Existing installs are migrated on load;
        // see lib/migrateCwd.ts.
        cwd: homeDir,
        keyboard: "en-US",
        theme: "tron",
        termFontSize: 15,
        audio: true,
        audioVolume: 1.0,
        disableFeedbackAudio: false,
        clockHours: 24,
        pingAddr: "1.1.1.1",
        port: 3000,
        nointro: false,
        nocursor: false,
        forceFullscreen: true,
        allowWindowed: false,
        excludeThreadsFromToplist: true,
        hideDotfiles: false,
        fsListView: false,
        experimentalGlobeFeatures: false,
        experimentalFeatures: false,
        externalIpLookup: true,
        // GeoIP is opt-in (Phase 16): the database is downloaded
        // from MaxMind with the user's own account ID + license
        // key; the fork does not redistribute it.
        geoIpLookup: false,
        maxmindAccountId: "",
        maxmindLicenseKey: "",
    };
}
