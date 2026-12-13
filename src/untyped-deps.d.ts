// Minimal declarations for dependencies whose types are not
// available to the checker: signale/which ship none, and the
// others' bundled .d.ts files are absent from src/node_modules
// (pruned install), so bun check reports TS7016 for them. Only
// the surface the main process actually uses is declared (same
// approach as bridge/mime-types.d.ts); these ambient declarations
// shadow any bundled types, so extend them when a new API is used.

declare module "signale" {
    // The log methods _boot/_multithread and the bridge use; this
    // is the same name set as BridgeLogger in bridge/context.ts.
    interface SignaleLogger {
        fatal: (...args: unknown[]) => void;
        error: (...args: unknown[]) => void;
        warn: (...args: unknown[]) => void;
        info: (...args: unknown[]) => void;
        debug: (...args: unknown[]) => void;
        note: (...args: unknown[]) => void;
        success: (...args: unknown[]) => void;
        pending: (...args: unknown[]) => void;
        watch: (...args: unknown[]) => void;
        complete: (...args: unknown[]) => void;
        start: (...args: unknown[]) => void;
        time: (...args: unknown[]) => void;
        timeEnd: (...args: unknown[]) => void;
    }
    const signale: SignaleLogger;
    export default signale;
}

declare module "which" {
    // Resolves to the executable path, rejects when not found.
    function which(cmd: string): Promise<string>;
    export default which;
}

declare module "shell-env" {
    // _boot reads the login-shell environment for the terminal.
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
    // _multithread/_siWorker dispatch by validated method name and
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

declare module "node-pty" {
    // classes/terminalServer spawns the shell and wires data/exit.
    export interface IPtyForkOptions {
        name?: string;
        cols?: number;
        rows?: number;
        cwd?: string;
        env?: Record<string, string>;
    }
    export interface IDisposable {
        dispose(): void;
    }
    export interface IPty {
        readonly pid: number;
        onData(listener: (data: string) => void): IDisposable;
        onExit(listener: (event: { exitCode: number; signal?: number }) => void): IDisposable;
        write(data: string): void;
        resize(cols: number, rows: number): void;
        kill(): void;
    }
    export function spawn(file: string, args: string[], options: IPtyForkOptions): IPty;
}
