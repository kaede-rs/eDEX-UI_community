import { flushSync, mount, unmount } from "svelte";
import ModalComponent, { type ModalButton, type ModalHandle, type ModalOptions } from "./Modal.svelte";

export type { ModalButton, ModalHandle, ModalOptions };

declare global {
    interface Window {
        Modal: typeof Modal;
    }
}

// Drop-in replacement for classes/modal.class.ts: same constructor
// signature, same instance shape, same window.Modal publication.
// The Svelte component is mounted on document.body, so
// div#modal_<id> stays a direct body child; unmount runs after the
// close blink removes the element, cleaning up anchor comments.
export class Modal {
    declare type: string;
    declare id: string;
    declare title: string;
    declare message: string;
    declare onclose: (() => void) | undefined;
    declare classes: string;

    private _handle: ModalHandle;

    constructor(options: ModalOptions, onclose?: () => void) {
        if (!options || !options.type) throw new Error("Missing parameters");

        const handle = {} as ModalHandle;
        this._handle = handle;
        // flushSync(mount): handle fields, registry entry, DOM,
        // focus class and listeners are all in place before the
        // constructor returns, as with the class version (callers
        // query the modal's DOM immediately, e.g. FuzzyFinder's
        // input; Svelte actions otherwise flush on a microtask).
        const instance = flushSync(() =>
            mount(ModalComponent, {
                target: document.body,
                props: {
                    options,
                    ...(onclose !== undefined ? { onclose } : {}),
                    handle,
                    onRemoved: () => {
                        void unmount(instance);
                    },
                },
            })
        );

        this.type = handle.type;
        this.id = handle.id;
        this.title = handle.title;
        this.message = handle.message;
        this.onclose = handle.onclose;
        this.classes = handle.classes;
    }

    close(): void {
        this._handle.close();
    }

    focus(): void {
        this._handle.focus();
    }

    unfocus(): void {
        this._handle.unfocus();
    }
}

// Interim bridge: classic-script consumers still resolve the bare
// `Modal` global until they import this module; publishing on
// window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.Modal = Modal;
}
