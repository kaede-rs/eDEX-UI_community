// formatBytes — a faithful port of the pretty-bytes algorithm
// with default options only (bits: false, binary: false, no locale).
// Parity is pinned by unit tests against the real pretty-bytes 7.2.0.
// pretty-bytes is ESM-only with no browser build, and the renderer no
// longer has require(); conninfo calls it with no options, so the
// options surface is dropped. Environment-agnostic like generateId:
// sets window.formatBytes in the renderer, module.exports in Node.
const BYTE_UNITS = ["B", "kB", "MB", "GB", "TB", "PB", "EB", "ZB", "YB"];

function formatBytes(number) {
    if (!Number.isFinite(number)) {
        throw new TypeError(`Expected a finite number, got ${typeof number}: ${number}`);
    }

    const UNITS = BYTE_UNITS;

    const isNegative = number < 0;
    const prefix = isNegative ? "-" : "";

    if (isNegative) {
        number = -number;
    }

    if (number < 1) {
        return prefix + number + " " + UNITS[0];
    }

    const exponent = Math.min(Math.floor(Math.log10(number) / 3), UNITS.length - 1);
    number /= Math.pow(1000, exponent);

    let numberString = Number(number.toPrecision(3));

    // pretty-bytes 7.x: a value that rounds up to the base is promoted to
    // the next unit (999500 bytes -> "1 MB", not "1000 kB"). 5.6.0 printed
    // the unpromoted form; the sweep pins the 7.2.0 behaviour.
    let unitIndex = exponent;
    if (numberString >= 1000 && unitIndex < UNITS.length - 1) {
        numberString /= 1000;
        unitIndex += 1;
    }

    const unit = UNITS[unitIndex];

    return prefix + numberString + " " + unit;
}

// Legacy filesystem-panel format (1024-based, "KB" labels, 2
// decimals). Kept byte-identical to the old inline _formatBytes so
// the file browser display does not change; conninfo uses the
// pretty-bytes format above.
function formatBytesLegacy(bytes, decimals) {
    if (bytes === 0) return "0 Bytes";
    const base = 1024;
    const places = decimals || 2;
    const units = ["Bytes", "KB", "MB", "GB", "TB", "PB", "EB", "ZB", "YB"];
    const exponent = Math.floor(Math.log(bytes) / Math.log(base));
    return parseFloat((bytes / Math.pow(base, exponent)).toFixed(places)) + " " + units[exponent];
}

if (typeof window !== "undefined") {
    window.formatBytes = formatBytes;
    window.formatBytesLegacy = formatBytesLegacy;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = formatBytes;
    module.exports.legacy = formatBytesLegacy;
}
