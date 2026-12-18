// Shell namespace of the window.edex bridge: openExternal (http(s)
// only) and openPath (capability-checked, allowlist policy in
// lib/openPathPolicy.js).
import * as fs from "node:fs";
import * as path from "node:path";
import { openPathVerdict } from "../lib/openPathPolicy.js";
import { invoke } from "./context.js";
import type { BridgeContext } from "./context.js";

// shell
// Only http(s) ever reaches shell.openExternal — arbitrary schemes
// (file:, ms-*, app-specific protocol handlers) are an execution
// vector from renderer content.
export function requireHttpUrl(urlString: unknown, reject: BridgeContext["reject"]): string {
    if (typeof urlString !== "string" || urlString.length > 4096) {
        reject("openExternal only allows http(s) URLs");
    }
    let parsed: URL;
    try {
        parsed = new URL(urlString);
    } catch {
        reject("openExternal only allows http(s) URLs");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        reject("openExternal only allows http(s) URLs");
    }
    return parsed.href;
}

// Electron shell.openPath resolved "" on success and an error
// string on failure; the injected opener returns boolean.
// Keep the old shape for the renderer.

export function registerShellBridge(ctx: BridgeContext): void {
    const { reject, requireAbsolutePath, fsCaps, confirmInMain } = ctx;
    const openPathOrError = (resolved: string): string => (ctx.openPath(resolved) ? "" : `Failed to open ${resolved}`);
    invoke("shell", "openExternal", (urlString) => {
        if (!ctx.openExternal(requireHttpUrl(urlString, reject))) {
            reject("openExternal failed");
        }
        return true;
    });
    invoke("shell", "openPath", async (targetPath) => {
        const resolved = requireAbsolutePath(targetPath, "openPath path");
        // Inspect -> (confirm) -> re-inspect: the confirm dialog
        // can sit open while the listed file is swapped for a
        // symlink to an executable/script, or chmod +x'd in
        // place. Pin the first dev+ino and re-run capability +
        // verdict after any await; only the identical, still-
        // allowed object is opened (writeFile does the same).
        let pinnedIdentity: string | null = null;
        let confirmedFor: string | null = null;
        for (;;) {
            if (!fsCaps.canOpen(resolved)) {
                reject("openPath denied: path was not listed in the file browser");
            }
            const stat = await fs.promises.stat(resolved).catch(() => null);
            if (!stat) reject("openPath denied: path does not exist");
            const identity = `${stat!.dev}:${stat!.ino}`;
            if (pinnedIdentity === null) pinnedIdentity = identity;
            else if (identity !== pinnedIdentity) {
                reject("openPath denied: path changed while confirming");
            }
            // Exact main-owned config files (settings.json/shortcuts.json)
            // open in the user's external editor unconditionally: the
            // path is main-chosen, not renderer-chosen.
            if (fsCaps.isProtected(resolved)) return openPathOrError(resolved);
            const isDirectory = stat!.isDirectory();
            // A bundle can hide behind a plain folder name; the
            // Contents/Info.plist marker is what makes it launchable.
            const hasInfoPlist =
                isDirectory &&
                (await fs.promises
                    .stat(path.join(resolved, "Contents", "Info.plist"))
                    .then((plist) => plist.isFile())
                    .catch(() => false));
            const verdict = openPathVerdict({
                name: path.basename(resolved),
                isDirectory,
                hasInfoPlist,
                executableBit: (stat!.mode & 0o111) !== 0,
                platform: process.platform,
            });
            if (verdict.action === "deny") {
                reject(`openPath denied: ${verdict.reason}`);
            }
            if (verdict.action === "confirm" && confirmedFor !== `${identity}:${verdict.reason}`) {
                if (
                    !(await confirmInMain(
                        "Open this file with the system association?",
                        `${resolved}\n\n${verdict.reason}. Opening it may run a program.`
                    ))
                ) {
                    reject("openPath cancelled by user");
                }
                confirmedFor = `${identity}:${verdict.reason}`;
                continue; // re-inspect before opening
            }
            return openPathOrError(resolved);
        }
    });
}

export const registerShell = registerShellBridge;
