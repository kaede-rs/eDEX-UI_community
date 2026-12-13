// Terminal fit correction (upstream #302): certain resolutions need
// a cols/rows nudge on top of FitAddon's proposal. Keyed on the
// window's own size, not screen.width/height: on
// multi-monitor/windowed setups the screen the window sits on is not
// the size the terminal actually has. Fullscreen is unchanged
// (inner size == display size there).

export interface TerminalFitCorrection {
    x: number;
    y: number;
}

/**
 * @param width window inner width (CSS px)
 * @param height window inner height (CSS px)
 * @param termFontSize configured terminal font size
 * @returns cols/rows correction
 */
export function terminalFitCorrection(width: number, height: number, termFontSize: number): TerminalFitCorrection {
    const w = Math.round(width);
    const h = Math.round(height);
    let x = 1;
    let y = 0;
    if (w > 0 && h > 0) {
        const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
        const d = gcd(w, h);
        if (d === 100) {
            y = 1;
            x = 3;
        }
        if (d === 256) x = 2;
    }
    if (termFontSize < 15) y = y - 1;
    return { x, y };
}

// Compat shim: classic-script renderer reads this off window until
// the renderer wiring phase switches it to module imports.
interface TerminalFitWindow {
    terminalFitCorrection: typeof terminalFitCorrection;
}
if (typeof window !== "undefined") {
    const w = window as unknown as TerminalFitWindow;
    w.terminalFitCorrection = terminalFitCorrection;
}
