// Terminal xterm palette computation (extracted from _boot.js so it
// is unit-testable). Color is injected: `color` is ESM-only and main
// loads it via require(esm). Invalid themeColor throws; invalid
// filter steps fall back to grayscale + 0.3 mix. Never returns NaN
// palette entries.
// Terminal xterm theme colors, computed in main because `color` is ESM-only
// (loaded via require(esm) above) and the renderer can no longer require() it. Faithful
// port of the validation + colorify logic from classes/terminal.class.js
// (see #483): string steps like "lighten(0.2)" are parsed into
// {func, arg}; "mix" gets the theme color as first argument; anything
// invalid (or no filter) falls back to grayscale + 0.3 mix with the theme
// color. Returns the 16 xterm palette entries as hex strings. Never throws
// on bad input: an unparseable themeColor falls back to white.
const TERMINAL_BASE_COLORS = {
    black: "#2e3436",
    red: "#cc0000",
    green: "#4e9a06",
    yellow: "#c4a000",
    blue: "#3465a4",
    magenta: "#75507b",
    cyan: "#06989a",
    white: "#d3d7cf",
    brightBlack: "#555753",
    brightRed: "#ef2929",
    brightGreen: "#8ae234",
    brightYellow: "#fce94f",
    brightBlue: "#729fcf",
    brightMagenta: "#ad7fa8",
    brightCyan: "#34e2e2",
    brightWhite: "#eeeeec",
};
function computeTerminalColors(Color, colorFilter, themeColor) {
    const themeMatch = typeof themeColor === "string" && /^rgb\((\d{1,3}), (\d{1,3}), (\d{1,3})\)$/.exec(themeColor);
    if (!themeMatch || themeMatch.slice(1).some((part) => Number(part) > 255)) {
        throw new Error("themeColor must be an rgb(r, g, b) string with components 0-255");
    }
    let doCustomFilter = false;
    let steps = [];
    if (Array.isArray(colorFilter) && colorFilter.length > 0 && colorFilter.length <= 16) {
        const parsed = colorFilter.slice();
        doCustomFilter = parsed.every((step, i, a) => {
            if (typeof step !== "string") return false;
            const func = step.slice(0, step.indexOf("("));
            switch (func) {
                case "negate":
                case "grayscale":
                    a[i] = { func, arg: [] };
                    return true;
                case "lighten":
                case "darken":
                case "saturate":
                case "desaturate":
                case "whiten":
                case "blacken":
                case "fade":
                case "opaquer":
                case "rotate":
                case "mix":
                    break;
                default:
                    return false;
            }
            const arg = step.slice(step.indexOf("(") + 1, step.indexOf(")"));
            // Number("") is 0 and typeof NaN is "number": both used to
            // pass here and poison the palette with NaN (Phase 10a).
            const value = Number(arg);
            const inRange = func === "rotate" ? value >= -360 && value <= 360 : value >= 0 && value <= 1;
            if (arg.trim() !== "" && Number.isFinite(value) && inRange) {
                a[i] = { func, arg: [value] };
                return true;
            }
            return false;
        });
        steps = parsed;
    }
    let colorify;
    if (doCustomFilter) {
        colorify = (base, target) => {
            let newColor = Color(base);
            target = Color(target);
            for (const step of steps) {
                if (step.func === "mix") {
                    newColor = newColor.mix(target, ...step.arg);
                } else {
                    newColor = newColor[step.func](...step.arg);
                }
            }
            return newColor.hex();
        };
    } else {
        colorify = (base, target) => Color(base).grayscale().mix(Color(target), 0.3).hex();
    }
    const out = {};
    for (const [key, base] of Object.entries(TERMINAL_BASE_COLORS)) {
        out[key] = colorify(base, themeColor);
    }
    return out;
}

module.exports = { computeTerminalColors, TERMINAL_BASE_COLORS };
