// Terminal WebSocket token auth: loopback bind + per-launch token
// delivered only via the bridge. Phase 11a: the token travels in
// the Sec-WebSocket-Protocol header, not the URL query, so it cannot
// leak through URL logging/history. The client offers
// ["edex-terminal", <token>]; the server selects "edex-terminal".
const crypto = require("crypto");

const TERMINAL_SUBPROTOCOL = "edex-terminal";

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

function tokenFromProtocols(headerValue) {
    if (typeof headerValue !== "string") return null;
    const protocols = headerValue.split(",").map((p) => p.trim());
    if (!protocols.includes(TERMINAL_SUBPROTOCOL)) return null;
    const token = protocols.find((p) => p !== TERMINAL_SUBPROTOCOL);
    return token || null;
}

// info: { remoteAddress, protocols } — the subset of the ws
// verifyClient request this policy needs.
function isAuthorizedTerminalClient(info, expectedToken) {
    if (!info || typeof expectedToken !== "string" || expectedToken.length === 0) return false;
    if (!isLoopbackAddress(info.remoteAddress)) return false;
    const presented = tokenFromProtocols(info.protocols);
    if (typeof presented !== "string" || presented.length !== expectedToken.length) return false;
    return crypto.timingSafeEqual(Buffer.from(presented), Buffer.from(expectedToken));
}

module.exports = {
    generateTerminalToken,
    isLoopbackAddress,
    tokenFromProtocols,
    isAuthorizedTerminalClient,
    TERMINAL_SUBPROTOCOL,
};
