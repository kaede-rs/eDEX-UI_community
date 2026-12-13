// Strip terminal escape/control sequences from clipboard text
// before it is typed into the shell. A pasted
// ESC[201~ would end bracketed paste early and let the rest of the
// clipboard execute as keystrokes; other C0 controls (\x03, \x15,
// ESC, ...) are keystrokes too. Newlines and tabs are kept —
// multiline paste keeps its confirm/bracketed-paste flow in
// terminal.class.js, and single-line text passes through unchanged.
export function sanitizePasteText(text: string): string {
    /* eslint-disable no-control-regex -- matching controls is the point */
    return String(text)
        .replace(/\u001b\[20[01]~/g, "")
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
    /* eslint-enable no-control-regex */
}

// Compat shim: classic-script renderer reads this off window until
// the renderer wiring phase switches it to module imports.
interface PasteSanitizeWindow {
    sanitizePasteText: typeof sanitizePasteText;
}
if (typeof window !== "undefined") {
    const w = window as unknown as PasteSanitizeWindow;
    w.sanitizePasteText = sanitizePasteText;
}
