// Public-IP classification for the geo bridge: private/loopback/
// link-local addresses are "no geo record", not an error.
const net = require("net");

/** @param {unknown} ip @returns {boolean} */
function isPublicIp(ip) {
    if (typeof ip !== "string") return false;
    const version = net.isIP(ip);
    if (version === 4) {
        const [a, b] = ip.split(".").map(Number);
        if (a === 0 || a === 10 || a === 127) return false;
        if (a === 169 && b === 254) return false;
        if (a === 172 && b >= 16 && b <= 31) return false;
        if (a === 192 && b === 168) return false;
        if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
        if (a >= 224) return false; // multicast / reserved
        return true;
    }
    if (version === 6) {
        const lower = ip.toLowerCase();
        if (lower === "::" || lower === "::1") return false;
        // fe80::/10 link-local, fc00::/7 unique-local, ff00::/8 multicast
        const first = parseInt(lower.split(":")[0] || "0", 16);
        if ((first & 0xffc0) === 0xfe80) return false;
        if ((first & 0xfe00) === 0xfc00) return false;
        if ((first & 0xff00) === 0xff00) return false;
        // IPv4-mapped ::ffff:a.b.c.d — classify by the embedded IPv4
        const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
        if (mapped) return isPublicIp(mapped[1]);
        return true;
    }
    return false;
}

module.exports = { isPublicIp };
