// formatBytes — a faithful port of the pretty-bytes 5.6.0 algorithm
// with default options only (bits: false, binary: false, no locale).
// pretty-bytes is CJS-only with no browser build, and the renderer no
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

    const numberString = Number(number.toPrecision(3));

    const unit = UNITS[exponent];

    return prefix + numberString + " " + unit;
}

if (typeof window !== "undefined") {
    window.formatBytes = formatBytes;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = formatBytes;
}
