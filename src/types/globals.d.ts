// Renderer window globals that are not owned by a single module:
// the sysinfo proxy (siProxy.ts), the modal registry
// (components/Modal.svelte), lazily loaded UMD bundles that
// publish constructors on window (howler, smoothie, xterm
// addons, encom-globe), and the keyboard password-mode flag.
// Everything else is declared by its producer: window.edex /
// settings / theme / mods / term / keyboard in
// src/renderer/context.ts (settings/theme shapes come from the
// valibot schema via src/shared/rpcSchema.ts), lib helpers are
// plain module imports. UMD shapes are the minimal surface the
// renderer actually calls; components that need more declare a
// structural local view at the call site.

// window.si: every property access returns a sysinfo call
// (siProxy). Methods the renderer calls through window.si get
// the minimal result shape their consumers read; the index
// signature covers the rest (panels with a structural local
// view narrow those themselves).
interface SiProxy {
    [method: string]: (...args: unknown[]) => Promise<unknown>;
    battery: () => Promise<{ hasBattery: boolean; isCharging: boolean; acConnected: boolean; percent: number }>;
    mem: () => Promise<{
        free: number;
        used: number;
        total: number;
        active: number;
        available: number;
        swapused: number;
        swaptotal: number;
    }>;
    system: () => Promise<{ manufacturer: string; model: string }>;
    chassis: () => Promise<{ type: string }>;
    networkInterfaces: () => Promise<
        Array<{ iface: string; operstate: string; internal: boolean; ip4: string; mac: string }>
    >;
    networkConnections: () => Promise<Array<{ peeraddress: string; state: string }>>;
    blockDevices: () => Promise<
        Array<{ mount: string; type: string; removable: boolean; label: string; name: string }>
    >;
    fsSize: () => Promise<Array<{ mount: string; use: number; size: number; used: number }>>;
}

interface HowlLike {
    play: () => boolean;
}

interface Window {
    si: SiProxy;
    modals: Record<string, { close: () => void; focus: () => void; unfocus: () => void }>;
    // UMD bundles loaded via loadScriptOnce (lib/pollWhileVisible).
    Howl: new (options: { src: string[]; volume?: number; preload?: boolean }) => HowlLike;
    Howler: { volume: (level?: number) => number; ctx?: AudioContext };
    TimeSeries: new () => { append: (time: number, value: number) => void };
    SmoothieChart: new (options: unknown) => {
        addTimeSeries: (
            series: { append: (time: number, value: number) => void },
            options: { lineWidth: number; strokeStyle: string }
        ) => void;
        streamTo: (canvas: HTMLElement | null, delay: number) => void;
        stop: () => void;
    };
    Terminal: new (options: Record<string, unknown>) => unknown;
    AttachAddon: { AttachAddon: new (socket: WebSocket) => unknown };
    FitAddon: { FitAddon: new () => { proposeDimensions: () => { cols: number; rows: number } | undefined } };
    WebglAddon: { WebglAddon: new () => { onContextLoss: (cb: () => void) => void; dispose: () => void } };
    ENCOM: {
        Globe: new (
            width: number,
            height: number,
            options: Record<string, unknown>
        ) => {
            domElement: HTMLElement;
            init: (color: unknown, callback: () => void) => void;
            tick: () => void;
        };
    };
    passwordMode: string;
}
