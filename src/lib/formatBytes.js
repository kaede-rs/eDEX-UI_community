// pretty-bytes (default options) port; parity pinned vs 7.2.0 in tests.
// ESM-only upstream + sandboxed renderer, hence the port.
const BYTE_UNITS = ["B", "kB", "MB", "GB", "TB", "PB", "EB", "ZB", "YB"];

/** @param {number} number @returns {string} */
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
/** @param {number} bytes @param {number} [decimals] @returns {string} */
function formatBytesLegacy(bytes, decimals) {
    if (bytes === 0) return "0 Bytes";
    const base = 1024;
    const places = decimals || 2;
    const units = ["Bytes", "KB", "MB", "GB", "TB", "PB", "EB", "ZB", "YB"];
    const exponent = Math.floor(Math.log(bytes) / Math.log(base));
    return parseFloat((bytes / Math.pow(base, exponent)).toFixed(places)) + " " + units[exponent];
}

// Usage aliases: network totals use pretty-bytes (1000-based),
// disk/file sizes keep the legacy 1024-based display. New code
// should call the alias matching what it displays.
const formatNetworkBytes = formatBytes;
const formatDiskSize = formatBytesLegacy;

if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- lib dual-export for classic-script renderer
    /** @type {any} */ (window).formatBytes = formatBytes;
    // eslint-disable-next-line no-restricted-syntax -- lib dual-export for classic-script renderer
    /** @type {any} */ (window).formatBytesLegacy = formatBytesLegacy;
    // eslint-disable-next-line no-restricted-syntax -- lib dual-export for classic-script renderer
    /** @type {any} */ (window).formatNetworkBytes = formatNetworkBytes;
    // eslint-disable-next-line no-restricted-syntax -- lib dual-export for classic-script renderer
    /** @type {any} */ (window).formatDiskSize = formatDiskSize;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = Object.assign(formatBytes, {
        legacy: formatBytesLegacy,
        formatNetworkBytes,
        formatDiskSize,
    });
}
