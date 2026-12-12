// Update namespace of the window.edex bridge. Disabled until the
// fork owner sets UPDATE_REPOSITORY below (see
// docs/FORK-PUBLICATION-CHECKLIST.md).
const https = require("https");
const { compareUpdateStatus } = require("../lib/updateStatus.js");

function registerUpdate(ctx) {
    const { ipc, handle, app, signale } = ctx;
    // update: the fork has no release repository yet. Checking upstream
    // GitSquared/edex-ui would offer upstream binaries as "updates" to
    // this fork, so the check is disabled until the fork owner sets
    // UPDATE_REPOSITORY (see docs/FORK-PUBLICATION-CHECKLIST.md).
    // When set, the
    // fetch is pinned to api.github.com/repos/<repo>, with status,
    // timeout and size validation, and the release URL must stay on
    // github.com/<repo>.
    const UPDATE_REPOSITORY = null; // TODO(fork owner): "owner/repo"
    handle(ipc, "edex:update:checkForUpdate", async () => {
        if (!UPDATE_REPOSITORY) {
            signale.info("UpdateChecker: no fork release repository configured; update check disabled.");
            return { status: "failed", error: "update check disabled: no fork repository configured" };
        }
        const current = app.getVersion();
        const options = {
            protocol: "https:",
            host: "api.github.com",
            path: `/repos/${UPDATE_REPOSITORY}/releases/latest`,
            headers: { "User-Agent": "eDEX-UI UpdateChecker", Accept: "application/vnd.github+json" },
            timeout: 5000,
        };
        return new Promise((resolve) => {
            const fail = (err) => {
                signale.note("UpdateChecker: Could not fetch latest release from GitHub's API.");
                signale.debug(`Error: ${err}`);
                resolve({ status: "failed", error: String(err && err.message ? err.message : err) });
            };
            const req = https.get(options, (res) => {
                if (res.statusCode !== 200) {
                    res.resume();
                    fail(new Error(`GitHub API returned HTTP ${res.statusCode}`));
                    return;
                }
                const chunks = [];
                let size = 0;
                res.on("data", (chunk) => {
                    size += chunk.length;
                    if (size > 1024 * 1024) {
                        req.destroy(new Error("GitHub API response too large"));
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on("end", () => {
                    try {
                        const release = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
                        if (typeof release.tag_name !== "string" || !/^v?\d+\.\d+\.\d+$/.test(release.tag_name)) {
                            throw new Error("GitHub release has no valid version tag");
                        }
                        const releaseUrl = new URL(release.html_url);
                        if (
                            releaseUrl.protocol !== "https:" ||
                            releaseUrl.host !== "github.com" ||
                            !releaseUrl.pathname.startsWith(`/${UPDATE_REPOSITORY}/releases/`)
                        ) {
                            throw new Error("GitHub release URL is outside the configured repository");
                        }
                        const status = compareUpdateStatus(current, release.tag_name);
                        if (status === "latest") signale.info("UpdateChecker: Running latest version.");
                        else if (status === "dev") {
                            signale.info("UpdateChecker: Running an unreleased, development version.");
                        } else {
                            signale.info(`UpdateChecker: New version ${release.tag_name} available.`);
                        }
                        resolve({ status, tag: release.tag_name, url: releaseUrl.href });
                    } catch (err) {
                        fail(err);
                    }
                });
            });
            req.on("timeout", () => req.destroy(new Error("GitHub API request timed out")));
            req.on("error", fail);
        });
    });
}

module.exports = { registerUpdate };
