// Effective xterm font size: configured size divided by
// devicePixelRatio keeps physical glyph size at the upstream value
// under fractional Wayland scaling.
export function terminalFontSize(configured: unknown, devicePixelRatio: unknown): number {
    const size = Number(configured) || 15;
    const scale = Number(devicePixelRatio);
    if (!Number.isFinite(scale) || scale <= 0) return size;
    return size / scale;
}
