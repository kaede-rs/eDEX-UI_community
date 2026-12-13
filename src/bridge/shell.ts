// Shell namespace of the window.edex bridge: openExternal (http(s)
// only) and openPath (capability-checked, allowlist policy in
// lib/openPathPolicy.js).
import * as fs from "node:fs";
import * as path from "node:path";
import { openPathVerdict } from "../lib/openPathPolicy.js";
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

export function registerShell(ctx: BridgeContext): void {
    const { ipc, handle, shell, reject, requireAbsolutePath, fsCaps, confirmInMain } = ctx;
    handle(ipc, "edex:shell:openExternal", async (e, urlString) => {
        await shell.openExternal(requireHttpUrl(urlString, reject));
        return true;
    });
    handle(ipc, "edex:shell:openPath", async (e, targetPath) => {
        const resolved = requireAbsolutePath(targetPath, "openPath path");
        if (!fsCaps.canOpen(resolved)) {
            reject("openPath denied: path was not listed in the file browser");
        }
        const stat = await fs.promises.stat(resolved).catch(() => null);
        if (!stat) reject("openPath denied: path does not exist");
        // Exact main-owned config files (settings.json/shortcuts.json)
        // open in the user's external editor unconditionally: the
        // path is main-chosen, not renderer-chosen.
        if (fsCaps.isProtected(resolved)) return shell.openPath(resolved);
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
        if (
            verdict.action === "confirm" &&
            !(await confirmInMain(
                "Open this file with the system association?",
                `${resolved}\n\n${verdict.reason}. Opening it may run a program.`
            ))
        ) {
            reject("openPath cancelled by user");
        }
        return shell.openPath(resolved);
    });
}
