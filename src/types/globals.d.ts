// Renderer globals published by _renderer.js / preload / lib scripts.
// Declared so checkJs can cover preload + classes incrementally;
// the ESM conversion deletes this file.
interface Window {
    edex: any;
    settings: any;
    si: any;
    theme: any;
    term: any;
    mods: any;
    keyboard: any;
    audioManager: any;
    edexPaths: any;
    edexAppInfo: any;
    edexState: any;
    _escapeHtml: (text: unknown) => string;
    _delay: (ms: number) => Promise<void>;
    formatBytes: any;
    formatBytesLegacy: any;
    formatNetworkBytes: any;
    formatDiskSize: any;
    terminalFontSize: any;
    terminalFitCorrection: any;
    shellQuote: any;
    generateId: any;
    TimeSeries: any;
    SmoothieChart: any;
    Howl: any;
    Howler: any;
    WebglAddon: any;
    AttachAddon: any;
    FitAddon: any;
    ENCOM: any;
    passwordMode: any;
    currentTerm: number;
    fsDisp: any;
    shortcuts: any;
    lastWindowState: any;
    termColors: any;
}
declare const pollWhileVisible: (fn: () => void, ms: number) => number;
declare const stopChartsWhenHidden: (charts: any[]) => void;
declare const loadScriptOnce: (src: string) => Promise<unknown>;
declare const loadCssOnce: (href: string) => Promise<unknown>;
declare const Modal: any;
declare const Terminal: any;
declare const Keyboard: any;
declare const settings: any;
