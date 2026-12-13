// Settings editor + file-editor save (extracted from _renderer.js).
// Loaded lazily with the panel classes;
// everything it needs is on window (settings, edex bridge, Modal).
// Defining window.openSettings here replaces the boot stub.
declare const module: { exports: Record<string, unknown> } | undefined;

export const openSettings = async (): Promise<void> => {
    if (document.getElementById("settingsEditor")) return;

    // Build lists of available keyboards, themes, monitors
    let keyboards = "",
        themes = "",
        monitors = "",
        ifaces = "";
    (await window.edex.assets.listKeyboards()).forEach((kb: string) => {
        if (kb === window.settings.keyboard) return;
        keyboards += `<option>${window._escapeHtml(kb)}</option>`;
    });
    (await window.edex.assets.listThemes()).forEach((th: string) => {
        if (th === window.settings.theme) return;
        themes += `<option>${window._escapeHtml(th)}</option>`;
    });
    for (let i = 0; i < (await window.edex.app.getAllDisplays()).length; i++) {
        if (i !== window.settings.monitor) monitors += `<option>${i}</option>`;
    }
    const nets = await window.si.networkInterfaces();
    nets.forEach((net: { iface: string }) => {
        if (net.iface !== window.mods.netstat.iface) ifaces += `<option>${window._escapeHtml(net.iface)}</option>`;
    });

    // Unlink the tactile keyboard from the terminal emulator to allow filling in the settings fields
    window.keyboard.detach();

    new Modal(
        {
            type: "custom",
            titleHtml: `Settings <i>(v${window._escapeHtml(window.edexAppInfo.version)})</i>`,
            html: `<table id="settingsEditor">
                    <tr>
                        <th>Key</th>
                        <th>Description</th>
                        <th>Value</th>
                    </tr>
                    <tr>
                        <td>shell</td>
                        <td>The program to run as a terminal emulator</td>
                        <td><input type="text" id="settingsEditor-shell" value="${window._escapeHtml(window.settings.shell)}"></td>
                    </tr>
                    <tr>
                        <td>shellArgs</td>
                        <td>Arguments to pass to the shell</td>
                        <td><input type="text" id="settingsEditor-shellArgs" value="${window._escapeHtml(Array.isArray(window.settings.shellArgs) ? window.settings.shellArgs.join(" ") : window.settings.shellArgs || "")}"></td>
                    </tr>
                    <tr>
                        <td>cwd</td>
                        <td>Working Directory to start in</td>
                        <td><input type="text" id="settingsEditor-cwd" value="${window._escapeHtml(window.settings.cwd)}"></td>
                    </tr>
                    <tr>
                        <td>env</td>
                        <td>Custom shell environment override</td>
                        <td><input type="text" id="settingsEditor-env" value="${window._escapeHtml(window.settings.env ? (typeof window.settings.env === "string" ? window.settings.env : JSON.stringify(window.settings.env)) : "")}"></td>
                    </tr>
                    <tr>
                        <td>username</td>
                        <td>Custom username to display at boot</td>
                        <td><input type="text" id="settingsEditor-username" value="${window._escapeHtml(window.settings.username || "")}"></td>
                    </tr>
                    <tr>
                        <td>keyboard</td>
                        <td>On-screen keyboard layout code</td>
                        <td><select id="settingsEditor-keyboard">
                            <option>${window._escapeHtml(window.settings.keyboard)}</option>
                            ${keyboards}
                        </select></td>
                    </tr>
                    <tr>
                        <td>theme</td>
                        <td>Name of the theme to load</td>
                        <td><select id="settingsEditor-theme">
                            <option>${window._escapeHtml(window.settings.theme)}</option>
                            ${themes}
                        </select></td>
                    </tr>
                    <tr>
                        <td>termFontSize</td>
                        <td>Size of the terminal text in pixels</td>
                        <td><input type="number" id="settingsEditor-termFontSize" value="${window._escapeHtml(window.settings.termFontSize)}"></td>
                    </tr>
                    <tr>
                        <td>audio</td>
                        <td>Activate audio sound effects</td>
                        <td><select id="settingsEditor-audio">
                            <option>${window.settings.audio}</option>
                            <option>${!window.settings.audio}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>audioVolume</td>
                        <td>Set default volume for sound effects (0.0 - 1.0)</td>
                        <td><input type="number" id="settingsEditor-audioVolume" value="${window._escapeHtml(window.settings.audioVolume ?? "1.0")}"></td>
                    </tr>
                    <tr>
                        <td>disableFeedbackAudio</td>
                        <td>Disable recurring feedback sound FX (input/output, mostly)</td>
                        <td><select id="settingsEditor-disableFeedbackAudio">
                            <option>${window.settings.disableFeedbackAudio}</option>
                            <option>${!window.settings.disableFeedbackAudio}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>port</td>
                        <td>Local port to use for UI-shell connection</td>
                        <td><input type="number" id="settingsEditor-port" value="${window._escapeHtml(window.settings.port)}"></td>
                    </tr>
                    <tr>
                        <td>pingAddr</td>
                        <td>IPv4 address to test Internet connectivity</td>
                        <td><input type="text" id="settingsEditor-pingAddr" value="${window._escapeHtml(window.settings.pingAddr || "1.1.1.1")}"></td>
                    </tr>
                    <tr>
                        <td>clockHours</td>
                        <td>Clock format (12/24 hours)</td>
                        <td><select id="settingsEditor-clockHours">
                            <option>${window.settings.clockHours === 12 ? "12" : "24"}</option>
                            <option>${window.settings.clockHours === 12 ? "24" : "12"}</option>
                        </select></td>
                    <tr>
                        <td>monitor</td>
                        <td>Which monitor to spawn the UI in (defaults to primary display)</td>
                        <td><select id="settingsEditor-monitor">
                            ${typeof window.settings.monitor !== "undefined" ? "<option>" + window.settings.monitor + "</option>" : ""}
                            ${monitors}
                        </select></td>
                    </tr>
                    <tr>
                        <td>nointro</td>
                        <td>Skip the intro boot log and logo${window.settings.nointroOverride ? " (Currently overridden by CLI flag)" : ""}</td>
                        <td><select id="settingsEditor-nointro">
                            <option>${window.settings.nointro}</option>
                            <option>${!window.settings.nointro}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>nocursor</td>
                        <td>Hide the mouse cursor${window.settings.nocursorOverride ? " (Currently overridden by CLI flag)" : ""}</td>
                        <td><select id="settingsEditor-nocursor">
                            <option>${window.settings.nocursor}</option>
                            <option>${!window.settings.nocursor}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>iface</td>
                        <td>Override the interface used for network monitoring</td>
                        <td><select id="settingsEditor-iface">
                            <option>${window._escapeHtml(window.mods.netstat.iface || "")}</option>
                            ${ifaces}
                        </select></td>
                    </tr>
                    <tr>
                        <td>allowWindowed</td>
                        <td>Allow using F11 key to set the UI in windowed mode</td>
                        <td><select id="settingsEditor-allowWindowed">
                            <option>${window.settings.allowWindowed}</option>
                            <option>${!window.settings.allowWindowed}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>keepGeometry</td>
                        <td>Try to keep a 16:9 aspect ratio in windowed mode</td>
                        <td><select id="settingsEditor-keepGeometry">
                            <option>${window.settings.keepGeometry === false ? "false" : "true"}</option>
                            <option>${window.settings.keepGeometry === false ? "true" : "false"}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>excludeThreadsFromToplist</td>
                        <td>Display threads in the top processes list</td>
                        <td><select id="settingsEditor-excludeThreadsFromToplist">
                            <option>${window.settings.excludeThreadsFromToplist}</option>
                            <option>${!window.settings.excludeThreadsFromToplist}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>hideDotfiles</td>
                        <td>Hide files and directories starting with a dot in file display</td>
                        <td><select id="settingsEditor-hideDotfiles">
                            <option>${window.settings.hideDotfiles}</option>
                            <option>${!window.settings.hideDotfiles}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>fsListView</td>
                        <td>Show files in a more detailed list instead of an icon grid</td>
                        <td><select id="settingsEditor-fsListView">
                            <option>${window.settings.fsListView}</option>
                            <option>${!window.settings.fsListView}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>experimentalGlobeFeatures</td>
                        <td>Toggle experimental features for the network globe</td>
                        <td><select id="settingsEditor-experimentalGlobeFeatures">
                            <option>${window.settings.experimentalGlobeFeatures}</option>
                            <option>${!window.settings.experimentalGlobeFeatures}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>externalIpLookup</td>
                        <td>Query myexternalip.com for the external IP / GeoIP display</td>
                        <td><select id="settingsEditor-externalIpLookup">
                            <option>${window.settings.externalIpLookup !== false}</option>
                            <option>${window.settings.externalIpLookup === false}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>geoIpLookup</td>
                        <td>Opt in to GeoIP: download the GeoLite2-City database from MaxMind with your own account (below) and look up the external IP location. Off by default; this product includes GeoLite Data created by MaxMind, available from https://www.maxmind.com, under the GeoLite EULA (https://www.maxmind.com/en/geolite/eula)</td>
                        <td><select id="settingsEditor-geoIpLookup">
                            <option>${window.settings.geoIpLookup === true}</option>
                            <option>${window.settings.geoIpLookup !== true}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>maxmindAccountId</td>
                        <td>Your MaxMind account ID (required for GeoIP; free account at maxmind.com)</td>
                        <td><input type="text" id="settingsEditor-maxmindAccountId" value="${window._escapeHtml(window.settings.maxmindAccountId || "")}"></td>
                    </tr>
                    <tr>
                        <td>maxmindLicenseKey</td>
                        <td>Your MaxMind license key. Secret: stored in settings.json, never logged; deleting it deletes the downloaded database</td>
                        <td><input type="password" id="settingsEditor-maxmindLicenseKey" value="${window._escapeHtml(window.settings.maxmindLicenseKey || "")}"></td>
                    </tr>
                    <tr>
                        <td>experimentalFeatures</td>
                        <td>Toggle Chrome's experimental web features (DANGEROUS)</td>
                        <td><select id="settingsEditor-experimentalFeatures">
                            <option>${window.settings.experimentalFeatures}</option>
                            <option>${!window.settings.experimentalFeatures}</option>
                        </select></td>
                    </tr>
                </table>
                <h6 id="settingsEditorStatus">Loaded values from memory</h6>
                <br>`,
            buttons: [
                {
                    label: "Open in External Editor",
                    action: async () => {
                        await window.edex.shell.openPath(`${window.edexPaths.userData}/settings.json`);
                        await window.edex.window.minimize();
                    },
                },
                { label: "Save to Disk", action: () => window.writeSettingsFile() },
                { label: "Reload UI", action: () => window.location.reload() },
                {
                    label: "Restart eDEX",
                    action: () => {
                        window.edex.app.relaunch();
                        window.edex.app.quit();
                    },
                },
            ],
        },
        () => {
            // Link the keyboard back to the terminal
            window.keyboard.attach();

            // Focus back on the term
            window.term[window.currentTerm]!.term.focus();
        }
    );
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.openSettings = openSettings;

export const writeFile = async (path: string): Promise<void> => {
    try {
        await window.edex.fs.writeFile(path, (document.getElementById("fileEdit") as HTMLInputElement).value);
        const status = document.getElementById("fedit-status") as HTMLElement;
        const saved = document.createElement("i");
        saved.textContent = "File saved.";
        status.replaceChildren(saved);
    } catch (err) {
        const status = document.getElementById("fedit-status") as HTMLElement;
        const failed = document.createElement("i");
        failed.textContent = `Save failed: ${err instanceof Error ? err.message : String(err)}`;
        status.replaceChildren(failed);
    }
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.writeFile = writeFile;

export const writeSettingsFile = async (): Promise<void> => {
    const fieldValue = (id: string): string => (document.getElementById(id) as HTMLInputElement).value;
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.settings = {
        shell: fieldValue("settingsEditor-shell"),
        shellArgs: fieldValue("settingsEditor-shellArgs"),
        cwd: fieldValue("settingsEditor-cwd"),
        env: fieldValue("settingsEditor-env"),
        username: fieldValue("settingsEditor-username"),
        keyboard: fieldValue("settingsEditor-keyboard"),
        theme: fieldValue("settingsEditor-theme"),
        termFontSize: Number(fieldValue("settingsEditor-termFontSize")),
        audio: fieldValue("settingsEditor-audio") === "true",
        audioVolume: Number(fieldValue("settingsEditor-audioVolume")),
        disableFeedbackAudio: fieldValue("settingsEditor-disableFeedbackAudio") === "true",
        pingAddr: fieldValue("settingsEditor-pingAddr"),
        clockHours: Number(fieldValue("settingsEditor-clockHours")),
        port: Number(fieldValue("settingsEditor-port")),
        monitor: Number(fieldValue("settingsEditor-monitor")),
        nointro: fieldValue("settingsEditor-nointro") === "true",
        nocursor: fieldValue("settingsEditor-nocursor") === "true",
        iface: fieldValue("settingsEditor-iface") || false,
        allowWindowed: fieldValue("settingsEditor-allowWindowed") === "true",
        forceFullscreen: window.settings.forceFullscreen,
        keepGeometry: fieldValue("settingsEditor-keepGeometry") === "true",
        excludeThreadsFromToplist: fieldValue("settingsEditor-excludeThreadsFromToplist") === "true",
        hideDotfiles: fieldValue("settingsEditor-hideDotfiles") === "true",
        fsListView: fieldValue("settingsEditor-fsListView") === "true",
        experimentalGlobeFeatures: fieldValue("settingsEditor-experimentalGlobeFeatures") === "true",
        experimentalFeatures: fieldValue("settingsEditor-experimentalFeatures") === "true",
        externalIpLookup: fieldValue("settingsEditor-externalIpLookup") === "true",
        geoIpLookup: fieldValue("settingsEditor-geoIpLookup") === "true",
        maxmindAccountId: fieldValue("settingsEditor-maxmindAccountId").trim(),
        maxmindLicenseKey: fieldValue("settingsEditor-maxmindLicenseKey").trim(),
    } as unknown as typeof window.settings;

    Object.keys(window.settings).forEach((key) => {
        const settingsRecord = window.settings as unknown as Record<string, unknown>;
        if (settingsRecord[key] === "undefined" || settingsRecord[key] === undefined) {
            delete settingsRecord[key];
        }
    });

    try {
        await window.edex.settings.saveSettings(window.settings);
        (document.getElementById("settingsEditorStatus") as HTMLElement).innerText =
            "New values written to settings.json file at " + new Date().toTimeString();
    } catch (err) {
        (document.getElementById("settingsEditorStatus") as HTMLElement).innerText =
            `Save failed: ${err instanceof Error ? err.message : String(err)}`;
    }
};
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.writeSettingsFile = writeSettingsFile;

// Guarded dual export: the renderer has no `module` global
// (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        openSettings,
        writeFile,
        writeSettingsFile,
    };
}
