// Terminal WebSocket token auth: loopback bind + per-launch token
// delivered only via the bridge.
const crypto = require("crypto");

function generateTerminalToken() {
    return crypto.randomBytes(32).toString("hex");
}

function isLoopbackAddress(address) {
    return (
        address === "127.0.0.1" ||
        address === "::1" ||
        address === "::ffff:127.0.0.1" ||
        (typeof address === "string" && /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(address))
    );
}

function tokenFromUrl(rawUrl) {
    try {
        return new URL(rawUrl, "http://127.0.0.1").searchParams.get("token");
    } catch {
        return null;
    }
}

// info: { remoteAddress, url } — the subset of the ws verifyClient
// request this policy needs.
function isAuthorizedTerminalClient(info, expectedToken) {
    if (!info || typeof expectedToken !== "string" || expectedToken.length === 0) return false;
    if (!isLoopbackAddress(info.remoteAddress)) return false;
    const presented = tokenFromUrl(info.url);
    if (typeof presented !== "string" || presented.length !== expectedToken.length) return false;
    return crypto.timingSafeEqual(Buffer.from(presented), Buffer.from(expectedToken));
}

module.exports = { generateTerminalToken, isLoopbackAddress, tokenFromUrl, isAuthorizedTerminalClient };
