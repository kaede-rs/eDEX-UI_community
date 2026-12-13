declare global {
    interface Window {
        UpdateChecker: typeof UpdateChecker;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

export class UpdateChecker {
    constructor() {
        // The GitHub check lives in main now (edex.update): it fetches
        // the latest release, compares it against the running version
        // and returns {status, tag, url} (or {status: "failed"}).
        this._check();
    }

    async _check(): Promise<void> {
        let result;
        try {
            result = await window.edex.update.checkForUpdate();
        } catch (e) {
            this._fail(e);
            return;
        }
        if (result.status === "failed") {
            this._fail(result.error || "unknown error");
            return;
        }
        switch (result.status) {
            case "latest":
                window.edex.log.log("info", "UpdateChecker: Running latest version.");
                break;
            case "dev":
                window.edex.log.log("info", "UpdateChecker: Running an unreleased, development version.");
                break;
            case "available": {
                const modal = new Modal({
                    type: "info",
                    title: "New version available",
                    messageHtml: `eDEX-UI <strong>${window._escapeHtml(result.tag)}</strong> is now available.<br/>Head over to <a href="#" data-update-url="${window._escapeHtml(result.url)}">github.com</a> to download the latest version.`,
                });
                document.querySelector(`#modal_${modal.id} a[data-update-url]`)?.addEventListener("click", (e) => {
                    e.preventDefault();
                    window.edex.shell.openExternal(result.url as string);
                });
                window.edex.log.log("info", `UpdateChecker: New version ${result.tag} available.`);
                break;
            }
            default:
                break;
        }
    }

    _fail(e: unknown): void {
        window.edex.log.log("note", "UpdateChecker: Could not fetch latest release from GitHub's API.");
        window.edex.log.log("debug", `Error: ${e}`);
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `UpdateChecker` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.UpdateChecker = UpdateChecker;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        UpdateChecker,
    };
}
