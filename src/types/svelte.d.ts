// Module shape for .svelte imports seen from plain .ts files
// (bun check). svelte-check typechecks the components themselves
// against their real exports; this declaration only needs the
// names .ts importers use, with the same shapes the components'
// <script module> blocks declare. Keep in sync when those change.
declare module "*.svelte" {
    import type { Component } from "svelte";

    const component: Component<Record<string, unknown>>;
    export default component;

    // BootLog.svelte
    export function displayLine(): Promise<boolean | undefined>;
    export function getDisplayName(): Promise<string | null>;

    // SettingsEditor.svelte
    export const writeFile: (path: string) => Promise<void>;
    export const writeSettingsFile: () => Promise<void>;

    // Modal.svelte
    export type ModalButton = { label: string; action?: () => unknown };
    export type ModalOptions = {
        type: string;
        title?: string;
        titleHtml?: string;
        message?: string;
        messageHtml?: string;
        html?: string;
        buttons?: ModalButton[];
    };
    export type ModalHandle = {
        type: string;
        id: string;
        title: string;
        message: string;
        onclose: (() => void) | undefined;
        classes: string;
        close: () => void;
        focus: () => void;
        unfocus: () => void;
    };

    // TerminalClient.svelte
    export type XTermLike = {
        cols: number;
        rows: number;
        options: { fontSize: number };
        modes?: { bracketedPasteMode: boolean };
        loadAddon: (addon: unknown) => void;
        open: (element: HTMLElement | null) => void;
        focus: () => void;
        attachCustomKeyEventHandler: (handler: (e: KeyboardEvent) => boolean) => void;
        resize: (cols: number, rows: number) => void;
        writeln: (data: string) => void;
        scrollLines: (amount: number) => void;
        hasSelection: () => boolean;
        getSelection: () => string;
        clearSelection: () => void;
    };
    export type TerminalClientOptions = {
        role: string;
        parentId: string;
        port?: number;
        retryConnect?: boolean;
    };
    export type TerminalClientHandle = {
        xTerm: new (options: Record<string, unknown>) => XTermLike;
        term: XTermLike;
        port: number;
        cwd: string;
        socket: WebSocket | null;
        oncwdchange: (cwd: string | null) => void;
        onprocesschange: ((process: string) => void) | undefined;
        onclose: ((e: unknown) => void) | undefined;
        fit: () => void;
        resize: (cols: number, rows: number) => void;
        write: (cmd: string) => void;
        writelr: (cmd: string) => void;
        resendCWD: () => void;
        clipboard: {
            copy: () => Promise<boolean | undefined>;
            paste: () => Promise<void>;
            didCopy: boolean;
        };
    };

    // FuzzyFinder.svelte
    export type FuzzyFinderHandle = {
        disp: ModalHandle;
        input: HTMLInputElement;
        results: HTMLElement;
        search: (text: string) => void;
        submit: () => Promise<void>;
    };
}
