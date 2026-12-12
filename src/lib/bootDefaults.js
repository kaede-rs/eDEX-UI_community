// Default settings (extracted from _boot.js for unit tests).
const os = require("os");

function defaultSettings(homeDir = os.homedir(), platform = process.platform) {
    return {
        shell: platform === "win32" ? "powershell.exe" : "bash",
        shellArgs: "",
        // Phase 8: start in the home directory, not the config dir
        // (upstream default). Existing installs are migrated on load;
        // see lib/migrateCwd.js.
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

module.exports = { defaultSettings };
