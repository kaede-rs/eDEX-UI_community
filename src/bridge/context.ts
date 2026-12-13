// Shared context for the bridge namespace modules in src/bridge/:
// stateful main-process objects and helpers the handlers close
// over. Stateless dependencies (node builtins, lib/ modules) are
// imported directly by each bridge module. win/matchIcon/
// actualTerminalPort are getters in _boot because they are
// assigned after the handlers register. This interface is the
// contract: bridge modules destructure only what they use.
import type { App, BrowserWindow, Clipboard, GlobalShortcut, IpcMain, Screen, Shell } from "electron";
import type { FsCapabilities } from "../lib/fsCapabilities.js";
import type { handle as ipcGuardHandle, on as ipcGuardOn } from "../lib/ipcGuard.js";

// signale ships no types; these are the log methods the bridge
// uses (the log namespace allowlists the same names).
export type LogType =
    | "fatal"
    | "error"
    | "warn"
    | "info"
    | "debug"
    | "note"
    | "success"
    | "pending"
    | "watch"
    | "complete"
    | "start"
    | "time"
    | "timeEnd";
export type BridgeLogger = Record<LogType, (...args: unknown[]) => void>;

// Sender/payload-guarded ipcMain.handle/on (lib/ipcGuard). Every
// payload argument is untrusted renderer input: unknown until the
// handler's own guards narrow it.
export type BridgeHandle = typeof ipcGuardHandle;
export type BridgeOn = typeof ipcGuardOn;

// Settings as loadSettings returns them: defaults merged, env and
// shellArgs normalized. Only the fields the bridge reads are
// named; the rest rides along for getSettings.
export interface BridgeSettings {
    [key: string]: unknown;
    shell: string;
    shellArgs: string[];
    cwd: string;
    env: Record<string, string>;
    pingAddr: string;
    externalIpLookup: boolean;
    geoIpLookup: boolean;
    maxmindAccountId: string;
    maxmindLicenseKey: string;
}

export interface BridgeContext {
    ipc: IpcMain;
    /** sender/payload-guarded ipcMain.handle */
    handle: BridgeHandle;
    /** sender/payload-guarded ipcMain.on */
    on: BridgeOn;
    signale: BridgeLogger;
    app: App;
    screen: Screen;
    shell: Shell;
    clipboard: Clipboard;
    globalShortcut: GlobalShortcut;
    srcDir: string;
    settingsFile: string;
    userDataDir: string;
    shortcutsFile: string;
    lastWindowStateFile: string;
    themesDir: string;
    kblayoutsDir: string;
    fontsDir: string;
    /** asset mirror completion */
    mirrorReady: Promise<void>;
    /** lazy file-icons.json loader */
    loadFileIcons: () => Record<string, unknown>;
    /** icon matcher (getter, lazy) */
    matchIcon: (name: string) => unknown;
    /** (getter) */
    win: BrowserWindow | null;
    /** (getter) */
    actualTerminalPort: number | null;
    bootTiming: (label: string, atMs?: number) => void;
    readJsonFile: (file: string) => unknown;
    readSettingsSync: () => BridgeSettings;
    reject: (message: string) => never;
    confirmInMain: (title: string, detail: string) => Promise<boolean>;
    requireAbsolutePath: (value: unknown, name: string) => string;
    requireName: (value: unknown, name: string) => string;
    validateSettingsSemantics: (settings: unknown) => Promise<void>;
    writeFileAtomicSync: (file: string, data: string) => void;
    getWin: () => BrowserWindow;
    fsCaps: FsCapabilities;
}
