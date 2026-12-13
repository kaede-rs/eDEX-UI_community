// Update namespace of the window.edex bridge. Checks the fork's
// own GitHub releases (never upstream: that would offer upstream
// binaries as "updates" to this fork).
import * as https from "node:https";
import { compareUpdateStatus } from "../lib/updateStatus.js";
import type { BridgeContext } from "./context.js";

export function registerUpdate(ctx: BridgeContext): void {
    const { ipc, handle, app, signale } = ctx;
    // The fetch is pinned to api.github.com/repos/<repo>, with
    // status, timeout and size validation, and the release URL
    // must stay on github.com/<repo>.
    const UPDATE_REPOSITORY = "kaede-rs/eDEX-UI_community";
    handle(ipc, "edex:update:checkForUpdate", async () => {
        const current = app.getVersion();
        const options = {
            protocol: "https:",
            host: "api.github.com",
            path: `/repos/${UPDATE_REPOSITORY}/releases/latest`,
            headers: { "User-Agent": "eDEX-UI-Community UpdateChecker", Accept: "application/vnd.github+json" },
            timeout: 5000,
        };
        return new Promise((resolve) => {
            const fail = (err: unknown): void => {
                signale.note("UpdateChecker: Could not fetch latest release from GitHub's API.");
                signale.debug(`Error: ${err}`);
                const message = err && typeof err === "object" && "message" in err ? err.message : undefined;
                resolve({ status: "failed", error: String(message ? message : err) });
            };
            const req = https.get(options, (res) => {
                if (res.statusCode !== 200) {
                    res.resume();
                    fail(new Error(`GitHub API returned HTTP ${res.statusCode}`));
                    return;
                }
                const chunks: Buffer[] = [];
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
