// Quote one argument for insertion into the user's shell (file-browser
// cd / path insertion, fuzzy finder). Single quotes are the only safe
// quoting in both POSIX shells and PowerShell: inside them, $, `, ",
// ;, |, & and whitespace are all literal. The one character that cannot
// appear inside single quotes is the quote itself — POSIX closes,
// escapes and reopens ('\''), PowerShell doubles it ('').
// Loaded as a classic script in the renderer (window.shellQuote) and
// require()d by unit tests.
function quoteShellArg(value, platform) {
    const text = String(value);
    if (platform === "win32") {
        return `'${text.replace(/'/g, "''")}'`;
    }
    return `'${text.replace(/'/g, `'\\''`)}'`;
}

if (typeof window !== "undefined") {
    window.shellQuote = quoteShellArg;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = { quoteShellArg };
}
