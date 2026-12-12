// Renderer globals published by _renderer.js / preload / lib scripts.
// Declared so checkJs can cover preload + classes incrementally;
// the ESM conversion deletes this file. Bridge/panel objects stay
// `any` (their shapes are the bridge contract, checked in main);
// plain data and lib functions get real types.
interface EdexState {
    skipAnimation: boolean;
    settings?: any;
    theme?: any;
    mods?: any;
    _skipIntro?: (event: Event) => void;
}
interface EdexPaths {
    userData: string;
    themesDir: string;
    keyboardsDir: string;
    fontsDir: string;
    [key: string]: string;
}
interface EdexAppInfo {
    version: string;
    electronVersion: string;
    platform: string;
    isArch: boolean;
    terminalPort: number;
    argv: { nointro: boolean; nocursor: boolean };
    [key: string]: unknown;
}
interface Window {
    edex: any;
    settings: any;
    si: any;
    theme: any;
    term: any;
    mods: any;
    modals: Record<string, any>;
    keyboard: any;
    audioManager: any;
    edexPaths: EdexPaths;
    edexAppInfo: EdexAppInfo;
    edexState: EdexState;
    _escapeHtml: (text: unknown) => string;
    _delay: (ms: number) => Promise<void>;
    formatBytes: (bytes: number) => string;
    formatBytesLegacy: (bytes: number, decimals?: number) => string;
    formatNetworkBytes: (bytes: number) => string;
    formatDiskSize: (bytes: number, decimals?: number) => string;
    terminalFontSize: (configured: number, devicePixelRatio: number) => number;
    terminalFitCorrection: (width: number, height: number, termFontSize: number) => { x: number; y: number };
    shellQuote: (value: string, platform: string, shell: string) => string;
    generateId: () => string;
    TimeSeries: any;
    SmoothieChart: any;
    Howl: any;
    Howler: any;
    WebglAddon: any;
    AttachAddon: any;
    FitAddon: any;
    ENCOM: any;
    Terminal: any;
    passwordMode: string;
    currentTerm: number;
    fsDisp: any;
    shortcuts: any[];
    lastWindowState: { useFullscreen?: boolean; [key: string]: unknown };
    termColors: Record<string, string> | undefined;
    activeFuzzyFinder: any;
    openSettings: () => Promise<void>;
    writeFile: (path: string) => Promise<void>;
    writeSettingsFile: () => Promise<void>;
    toggleFullScreen: () => void;
    sanitizePasteText: (text: string) => string;
}
declare const pollWhileVisible: (fn: () => void, ms: number) => number;
declare const stopChartsWhenHidden: (charts: any[]) => void;
declare const loadScriptOnce: (src: string) => Promise<unknown>;
declare const loadCssOnce: (href: string) => Promise<unknown>;
declare const Modal: any;
declare const Keyboard: any;
declare const settings: any;
declare const edexAppInfo: EdexAppInfo;
declare const _delay: (ms: number) => Promise<void>;
declare const initGraphicalErrorHandling: () => void;
declare const initSystemInformationProxy: () => void;
declare const waitForFonts: () => Promise<void>;
declare const initUI: () => Promise<void>;
declare const reportBootFailure: (err: unknown) => void;
