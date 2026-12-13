// Runtime-only 128-bit hex IDs via WebCrypto (renderer + Node).
export function generateId(): string {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Compat shim: classic-script renderer reads this off window until
// the renderer wiring phase switches it to module imports.
interface GenerateIdWindow {
    generateId: typeof generateId;
}
if (typeof window !== "undefined") {
    const w = window as unknown as GenerateIdWindow;
    w.generateId = generateId;
}
