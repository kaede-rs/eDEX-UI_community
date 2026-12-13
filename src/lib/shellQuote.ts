// Quote one argument for insertion into the terminal (file-browser
// click / fuzzy finder). POSIX shells and PowerShell take single
// quotes; cmd.exe takes double quotes and still expands %VAR%
// inside them, so cmd values containing % or " are refused.
//
// Control characters (C0 + DEL) are refused outright, tab included:
// the quoted text is typed into the terminal, where \x03/\x15/\r
// are keystrokes, not filename bytes, and a tab would trigger
// completion mid-quote. Callers catch the throw and no-op.
// eslint-disable-next-line no-control-regex -- matching controls is the point
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * @param value
 * @param platform
 * @param shell configured shell name/path, if known
 */
export function quoteShellArg(value: string, platform?: string, shell?: string): string {
    const text = String(value);
    if (CONTROL_CHARS.test(text)) {
        throw new Error("refusing to type a path containing control characters into the terminal");
    }
    const shellBase = typeof shell === "string" ? (shell.split(/[\\/]/).pop() || "").toLowerCase() : "";
    if (shellBase === "cmd" || shellBase === "cmd.exe") {
        if (/["%]/.test(text)) {
            throw new Error('refusing to type a path containing " or % into cmd.exe');
        }
        return `"${text}"`;
    }
    if (platform === "win32") {
        // PowerShell single-quoted strings: '' is an escaped quote.
        return `'${text.replace(/'/g, "''")}'`;
    }
    return `'${text.replace(/'/g, `'\\''`)}'`;
}

// Compat shim: classic-script renderer reads this off window until
// the renderer wiring phase switches it to module imports.
interface ShellQuoteWindow {
    shellQuote: typeof quoteShellArg;
}
if (typeof window !== "undefined") {
    const w = window as unknown as ShellQuoteWindow;
    w.shellQuote = quoteShellArg;
}
