// Single-quote one argument for POSIX shells / PowerShell insertion.
/** @param {string} value @param {string} [platform] @returns {string} */
function quoteShellArg(value, platform) {
    const text = String(value);
    if (platform === "win32") {
        return `'${text.replace(/'/g, "''")}'`;
    }
    return `'${text.replace(/'/g, `'\\''`)}'`;
}

if (typeof window !== "undefined") {
    /** @type {any} */ (window).shellQuote = quoteShellArg;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = { quoteShellArg };
}
