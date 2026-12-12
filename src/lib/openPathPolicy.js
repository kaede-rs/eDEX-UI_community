"use strict";

// openPath policy: shell.openPath hands the target to the OS
// association, which for script/executable types means running it.
// The old denylist missed whole classes (.lnk/.url/.hta/.js/.vbs/
// .reg/.msc/.cpl/.scf, .html/.svg, .app bundles opened as
// directories), so this is an allowlist: known document/image/
// media/text/archive/font types open directly, known-dangerous
// types are refused outright, and everything else (unknown or
// extensionless) needs a main-side confirmation showing the path.
// Executable-bit files are refused on POSIX even when allowlisted.
// Exact main-owned config files (settings.json/shortcuts.json) are
// exempted by the caller via fsCaps.isProtected, not here.

// Types whose OS association executes code or script, plus
// script-bearing documents (.html/.svg run script in a browser)
// and installers. Refused, no confirmation bypass.
const REFUSED_EXTENSIONS = new Set([
    // Executables / installers / packages
    ".exe",
    ".bat",
    ".cmd",
    ".com",
    ".scr",
    ".pif",
    ".msi",
    ".appx",
    ".msix",
    ".msixbundle",
    ".appxbundle",
    ".pkg",
    ".dmg",
    ".deb",
    ".rpm",
    ".appimage",
    ".run",
    ".bin",
    ".jar",
    ".application",
    ".xbap",
    ".gadget",
    // Shortcuts / links that launch something else
    ".lnk",
    ".url",
    ".scf",
    ".desktop",
    // Script hosts and shell scripts
    ".ps1",
    ".psm1",
    ".sh",
    ".bash",
    ".zsh",
    ".command",
    ".tool",
    ".workflow",
    ".action",
    ".scpt",
    ".hta",
    ".js",
    ".mjs",
    ".cjs",
    ".jse",
    ".vbs",
    ".vbe",
    ".wsf",
    ".wsh",
    ".ws",
    ".wsc",
    // System configuration that applies on open
    ".reg",
    ".msc",
    ".cpl",
    ".inf",
    ".ins",
    ".isp",
    // Script-bearing documents
    ".html",
    ".htm",
    ".xhtml",
    ".mht",
    ".mhtml",
    ".svg",
    ".chm",
]);

// Document/image/media/text/archive/font types that open in a
// viewer or editor. Source code is deliberately absent: its
// association may be an interpreter (notably on Windows), so it
// falls through to confirmation.
const ALLOWED_EXTENSIONS = new Set([
    // Documents / text / data
    ".pdf",
    ".txt",
    ".text",
    ".md",
    ".markdown",
    ".rst",
    ".log",
    ".json",
    ".jsonc",
    ".yaml",
    ".yml",
    ".toml",
    ".ini",
    ".cfg",
    ".conf",
    ".csv",
    ".tsv",
    ".doc",
    ".docx",
    ".odt",
    ".rtf",
    ".xls",
    ".xlsx",
    ".ods",
    ".ppt",
    ".pptx",
    ".odp",
    ".epub",
    ".mobi",
    ".azw3",
    // Images (no .svg: script-bearing)
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".bmp",
    ".ico",
    ".tif",
    ".tiff",
    ".avif",
    ".heic",
    ".heif",
    // Audio / video
    ".mp3",
    ".wav",
    ".flac",
    ".ogg",
    ".oga",
    ".m4a",
    ".aac",
    ".opus",
    ".wma",
    ".mp4",
    ".m4v",
    ".mkv",
    ".webm",
    ".mov",
    ".avi",
    ".wmv",
    ".mpg",
    ".mpeg",
    ".3gp",
    // Archives
    ".zip",
    ".tar",
    ".gz",
    ".tgz",
    ".bz2",
    ".xz",
    ".7z",
    ".rar",
    ".zst",
    ".lz4",
    // Fonts
    ".ttf",
    ".otf",
    ".ttc",
    ".woff",
    ".woff2",
]);

// Directory suffixes that are application bundles, not folders:
// opening one launches the app.
const BUNDLE_SUFFIXES = [".app", ".appx", ".appxbundle", ".msix", ".msixbundle"];

/**
 * @param {string} name basename of the target
 * @returns {string} lowercased extension including the dot, or ""
 */
function extensionOf(name) {
    const dot = name.lastIndexOf(".");
    // No dot, or a dotfile (".bashrc" has no extension).
    if (dot <= 0) return "";
    return name.slice(dot).toLowerCase();
}

/**
 * Decide whether shell.openPath may open a target.
 * @param {{ name: string, isDirectory: boolean, hasInfoPlist?: boolean,
 *   executableBit?: boolean, platform?: string }} target
 *   hasInfoPlist: main found Contents/Info.plist inside a directory
 *   (a bundle whose name carries no bundle suffix).
 * @returns {{ action: "allow" | "deny" | "confirm", extension: string, reason: string }}
 */
function openPathVerdict(target) {
    const extension = extensionOf(target.name);
    if (target.isDirectory) {
        const lowerName = target.name.toLowerCase();
        if (BUNDLE_SUFFIXES.some((suffix) => lowerName.endsWith(suffix)) || target.hasInfoPlist) {
            return { action: "deny", extension, reason: "application bundles are not opened" };
        }
        return { action: "allow", extension, reason: "directory" };
    }
    if (target.platform !== "win32" && target.executableBit) {
        return { action: "deny", extension, reason: "executable files are not opened" };
    }
    if (REFUSED_EXTENSIONS.has(extension)) {
        return { action: "deny", extension, reason: `executable or script-bearing file type (${extension})` };
    }
    if (ALLOWED_EXTENSIONS.has(extension)) {
        return { action: "allow", extension, reason: "allowlisted document/media type" };
    }
    return {
        action: "confirm",
        extension,
        reason: extension ? `unknown file type (${extension})` : "file has no extension",
    };
}

module.exports = { openPathVerdict, extensionOf };
