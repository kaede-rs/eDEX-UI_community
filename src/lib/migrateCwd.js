"use strict";

// Migrate settings.cwd from the old config-dir default to home,
// only when it still equals that default.
const path = require("path");

// Start-directory migration (Phase 8).
//
// Upstream's default settings.cwd is the config/userData dir, so the
// terminal (and the filesystem panel following it) opens there. The fork
// defaults to the home directory instead. Changing only the fresh-install
// default would not affect existing installs, whose settings.json
// already carries the old default — so migrate exactly that value:
// if settings.cwd is the old default config dir, rewrite it to the
// home directory once. Any other value was deliberately set by the
// user and is never touched.
//
// Returns true when settings.cwd was rewritten.
/** @param {any} settings @param {string} userDataDir @param {string} homeDir @returns {boolean} */
function migrateSettingsCwd(settings, userDataDir, homeDir) {
    if (!settings || typeof settings.cwd !== "string") return false;
    if (path.resolve(settings.cwd) !== path.resolve(userDataDir)) return false;
    if (path.resolve(homeDir) === path.resolve(userDataDir)) return false;
    settings.cwd = homeDir;
    return true;
}

module.exports = { migrateSettingsCwd };
