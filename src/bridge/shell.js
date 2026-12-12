// Shell namespace of the window.edex bridge: openExternal (http(s)
// only) and openPath (capability-checked, executables refused).
const fs = require("fs");
const path = require("path");

// shell
// Only http(s) ever reaches shell.openExternal — arbitrary schemes
// (file:, ms-*, app-specific protocol handlers) are an execution
// vector from renderer content.
function requireHttpUrl(urlString, reject) {
    if (typeof urlString !== "string" || urlString.length > 4096) {
        reject("openExternal only allows http(s) URLs");
    }
    let parsed;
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

function registerShell(ctx) {
    const { ipc, handle, shell, reject, requireAbsolutePath, fsCaps } = ctx;
    handle(ipc, "edex:shell:openExternal", async (e, urlString) => {
        await shell.openExternal(requireHttpUrl(urlString, reject));
        return true;
    });
    const EXECUTABLE_EXTENSIONS = new Set([
        ".exe",
        ".bat",
        ".cmd",
        ".com",
        ".scr",
        ".ps1",
        ".sh",
        ".bash",
        ".zsh",
        ".desktop",
        ".appimage",
        ".msi",
        ".jar",
        ".run",
        ".bin",
    ]);
    handle(ipc, "edex:shell:openPath", async (e, targetPath) => {
        const resolved = requireAbsolutePath(targetPath, "openPath path");
        if (!fsCaps.canOpen(resolved)) {
            reject("openPath denied: path was not listed in the file browser");
        }
        const stat = /** @type {import("fs").Stats} */ (await fs.promises.stat(resolved).catch(() => null));
        if (!stat) reject("openPath denied: path does not exist");
        if (!stat.isDirectory()) {
            if (EXECUTABLE_EXTENSIONS.has(path.extname(resolved).toLowerCase())) {
                reject("openPath denied: executable file types are not opened");
            }
            if (process.platform !== "win32" && (stat.mode & 0o111) !== 0) {
                reject("openPath denied: executable files are not opened");
            }
        }
        return shell.openPath(resolved);
    });
}

module.exports = { registerShell, requireHttpUrl };
