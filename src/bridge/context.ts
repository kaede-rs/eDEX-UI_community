// Bridge context contract. The canonical shape is BootContext
// (src/main/bootContext.ts), built by boot; bridge modules
// destructure only what they use. win/actualTerminalPort are
// getters there because they are assigned after handlers register.
import { registerInvoke, registerSend } from "../main/rpcRegistry.js";
import type { BootContext, BootLogger, BootSettings, LogType, WindowAdapter } from "../main/bootContext.js";

export type { BootContext, BootLogger, BootSettings, LogType, WindowAdapter };
export type BridgeContext = BootContext;
export type BridgeLogger = BootLogger;
export type BridgeSettings = BootSettings;

// Registration helpers. Payload caps and unknown-method rejection
// live in the RPC registry (src/main/rpcRegistry.ts); sender
// identity is the RPC transport's per-view token, replacing
// ipcGuard's Electron sender/frame check.
export function invoke(namespace: string, method: string, handler: (...args: unknown[]) => unknown): void {
    registerInvoke(namespace, method, handler);
}

export function send(namespace: string, method: string, handler: (...args: unknown[]) => void): void {
    registerSend(namespace, method, handler);
}

// Sysinfo service surface (src/main/sysinfo.ts SysinfoService).
export interface SysinfoLike {
    call(type: unknown, ...args: unknown[]): Promise<unknown>;
    subscribe(): void;
    setActive(active: boolean): void;
    setIface(iface: unknown): void;
}
