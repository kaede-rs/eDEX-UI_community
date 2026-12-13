// ws 8 delivers Buffer frames; node-pty flow control expects the
// string ws 7 delivered.
export function normalizeWsMessage(msg: string | { toString(): string }): string {
    return typeof msg === "string" ? msg : msg.toString();
}
