import { test } from "node:test";
import assert from "node:assert/strict";
import { compareUpdateStatus } from "../../src/lib/updateStatus.js";
import { validateSettings, validateWindowState } from "../../src/lib/validateSettings.js";

// Pins the Phase 5a bridge behaviour: the update comparison moved verbatim
// from classes/updateChecker.class.js into main (lib/updateStatus.js), and
// the settings validation is strict — known keys only, unknown keys are
// rejected, not stripped (renderer-bridge.md §2.2, §2.11).

test("compareUpdateStatus returns latest when tag equals current", () => {
    assert.equal(compareUpdateStatus("2.2.8", "v2.2.8"), "latest");
});

test("compareUpdateStatus returns available for a newer tag", () => {
    assert.equal(compareUpdateStatus("2.2.8", "v2.3.0"), "available");
});

test("compareUpdateStatus returns dev when the tag is numerically older", () => {
    assert.equal(compareUpdateStatus("2.2.8", "v2.2.7"), "dev");
    assert.equal(compareUpdateStatus("2.2.10", "v2.2.9"), "dev");
});

test("compareUpdateStatus strips -pre from current before comparing", () => {
    assert.equal(compareUpdateStatus("2.2.8-pre", "v2.2.7"), "dev");
});

test("validateSettings accepts the default settings shape", () => {
    validateSettings({
        shell: "bash",
        shellArgs: "",
        cwd: "/tmp",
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
    });
});

test("validateSettings accepts the editor-built shape (env string, iface false)", () => {
    validateSettings({ shell: "bash", env: "", username: "example", monitor: 0, iface: false, keepGeometry: true });
    validateSettings({ env: { FOO: "bar" } });
});

test("validateSettings rejects unknown keys instead of stripping them", () => {
    assert.throws(() => validateSettings({ shell: "bash", shel: "bash" }), /unknown settings key: shel/);
});

test("validateSettings rejects wrong types and out-of-range values", () => {
    assert.throws(() => validateSettings({ port: 0 }), /port must be an integer 1-65535/);
    assert.throws(() => validateSettings({ port: 70000 }), /port must be an integer 1-65535/);
    assert.throws(() => validateSettings({ port: "3000" }), /port must be an integer 1-65535/);
    assert.throws(() => validateSettings({ audioVolume: 1.5 }), /audioVolume must be a number 0-1/);
    assert.throws(() => validateSettings({ theme: 42 }), /theme must be a string/);
    assert.throws(() => validateSettings({ env: { FOO: 42 } }), /env must be a string or an object/);
    assert.throws(() => validateSettings("bash"), /settings must be an object/);
});

test("validateWindowState accepts only {useFullscreen: boolean}", () => {
    validateWindowState({ useFullscreen: true });
    assert.throws(() => validateWindowState({ useFullscreen: "yes" }), /useFullscreen must be a boolean/);
    assert.throws(() => validateWindowState({ useFullscreen: true, extra: 1 }), /unknown window state key/);
});
