// Minimal declarations for dependencies whose types are not
// available to the checker: their bundled .d.ts files are not
// picked up by bun check (TS7016). Only the surface the main
// process actually uses is declared (same
// approach as bridge/mime-types.d.ts); these ambient declarations
// shadow any bundled types, so extend them when a new API is used.

declare module "shell-env" {
    // main/boot reads the login-shell environment for the terminal.
    export function shellEnv(shell?: string): Promise<Record<string, string | undefined>>;
}

declare module "username" {
    // bridge/assets resolves the display name; undefined when no
    // source (env, os.userInfo, id/whoami) yields one.
    export function username(): Promise<string | undefined>;
}

declare module "color" {
    // bridge/terminal passes the factory to computeTerminalColors;
    // ColorFactory in lib/terminalColors is exactly that surface.
    import type { ColorFactory } from "./lib/terminalColors.js";
    const Color: ColorFactory;
    export default Color;
}

declare module "maxmind" {
    // lib/geoLookup opens the downloaded database; records stay
    // unknown (renderer-boundary data, validated by consumers),
    // matching GeoReader there.
    export interface Reader {
        get(ip: string): unknown;
    }
    export function open(filepath: string): Promise<Reader>;
}

declare module "systeminformation" {
    // main/sysinfo + siWorker dispatch by validated method name and
    // treat results as unknown; the name set is the allowlist in
    // lib/sysinfoSchema (minus its internal processes* views,
    // which are never dispatched under those names).
    type SysinfoMethod = (...args: unknown[]) => Promise<unknown>;
    export const battery: SysinfoMethod;
    export const blockDevices: SysinfoMethod;
    export const chassis: SysinfoMethod;
    export const cpu: SysinfoMethod;
    export const cpuCurrentSpeed: SysinfoMethod;
    export const cpuTemperature: SysinfoMethod;
    export const currentLoad: SysinfoMethod;
    export const fsSize: SysinfoMethod;
    export const mem: SysinfoMethod;
    export const networkConnections: SysinfoMethod;
    export const networkInterfaces: SysinfoMethod;
    export const networkStats: (iface?: string) => Promise<unknown>;
    export const processes: SysinfoMethod;
    export const system: SysinfoMethod;
}
