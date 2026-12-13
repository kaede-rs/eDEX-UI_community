declare global {
    interface Window {
        Modal: typeof Modal;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

type ModalButton = { label: string; action?: () => unknown };
type ModalOptions = {
    type: string;
    title?: string;
    titleHtml?: string;
    message?: string;
    messageHtml?: string;
    html?: string;
    buttons?: ModalButton[];
};
// Drag state stashed on the modal element itself.
type DraggedModal = HTMLElement & {
    zindex: string | null;
    posX: number;
    posY: number;
    lastMouseX: number;
    lastMouseY: number;
};

// Buttons are real functions now (no onclick code strings — the renderer
// has no eval and no Node access after the bridge flip): one delegated
// click listener on the modal element dispatches by data-modal-button.
// window.generateId comes from lib/generateId.js (classic script in
// ui.html, loaded before this file).
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.modals = {};
}

export class Modal {
    declare type: string;
    declare id: string;
    declare title: string;
    declare message: string;
    declare onclose: (() => void) | undefined;
    declare classes: string;

    constructor(options: ModalOptions, onclose?: () => void) {
        if (!options || !options.type) throw new Error("Missing parameters");

        this.type = options.type;
        this.id = window.generateId();
        while (typeof window.modals[this.id] !== "undefined") {
            this.id = window.generateId();
        }
        this.title = options.title || options.type || "Modal window";
        this.message = options.message || "Lorem ipsum dolor sit amet.";
        this.onclose = onclose;
        this.classes = "modal_popup";
        let buttons: ModalButton[] = [];
        const augs: string[] = [];
        let zindex: number;

        // Reserve a slot in window.modals
        window.modals[this.id] = {};

        switch (this.type) {
            case "error":
                this.classes += " error";
                zindex = 1500;
                buttons.push(
                    { label: "PANIC", action: () => this.close() },
                    { label: "RELOAD", action: () => window.location.reload() }
                );
                augs.push("tr-clip", "bl-rect", "r-clip");
                break;
            case "warning":
                this.classes += " warning";
                zindex = 1000;
                buttons.push({ label: "OK", action: () => this.close() });
                augs.push("bl-clip", "tr-clip", "r-rect", "b-rect");
                break;
            case "custom":
                this.classes += " info custom";
                zindex = 500;
                buttons = options.buttons || [];
                buttons.push({ label: "Close", action: () => this.close() });
                augs.push("tr-clip", "bl-clip");
                break;
            default:
                this.classes += " info";
                zindex = 500;
                buttons.push({ label: "OK", action: () => this.close() });
                augs.push("tr-clip", "bl-clip");
                break;
        }

        // augmented-ui 2 matches only [data-augmented-ui]
        // (v1 matched bare [augmented-ui]); the v1 "exe" token no longer
        // exists in v2 — the core applies clip-path to the attribute
        // itself. The "both" token is v2's replacement for what "exe"
        // enabled: border + inlay layers. (Border size moved to
        // --aug-border-all and inlay distance to --aug-inlay-all in
        // modal.css — in v2 --aug-border/--aug-inlay are just toggles.)
        //
        // the modal is built with DOM APIs. Title and
        // message are untrusted strings (filenames, errors, process
        // names) and go through textContent, never innerHTML. Only
        // options.html / options.messageHtml — app-generated templates
        // whose interpolations callers escape — are parsed as HTML.
        const element = document.createElement("div");
        element.id = `modal_${this.id}`;
        element.className = this.classes;
        element.style.zIndex = String(zindex + Object.keys(window.modals).length);
        element.dataset.augmentedUi = `${augs.join(" ")} both`;

        const titleElement = document.createElement("h1");
        if (typeof options.titleHtml === "string") {
            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
            titleElement.innerHTML = options.titleHtml;
        } else {
            titleElement.textContent = String(this.title);
        }
        element.appendChild(titleElement);

        if (this.type === "custom") {
            const content = document.createElement("div");
            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
            content.innerHTML = options.html || "";
            // The buttons container must stay the modal's last child
            // (modal.css targets div:last-child), so unwrap the
            // template's top-level nodes into the modal directly.
            while (content.firstChild) element.appendChild(content.firstChild);
        } else {
            const messageElement = document.createElement("h5");
            if (typeof options.messageHtml === "string") {
                // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                messageElement.innerHTML = options.messageHtml;
            } else {
                messageElement.textContent = String(this.message);
                messageElement.style.whiteSpace = "pre-line";
            }
            element.appendChild(messageElement);
        }

        const buttonsContainer = document.createElement("div");
        buttons.forEach((b, index) => {
            const button = document.createElement("button");
            button.dataset.modalButton = String(index);
            button.textContent = String(b.label);
            buttonsContainer.appendChild(button);
        });
        element.appendChild(buttonsContainer);

        element.addEventListener("mousedown", () => {
            this.focus();
        });
        element.addEventListener("touchstart", () => {
            this.focus();
        });

        switch (this.type) {
            case "error":
                window.audioManager.error.play();
                break;
            case "warning":
                window.audioManager.alarm.play();
                break;
            default:
                window.audioManager.info.play();
                break;
        }
        window.modals[this.id] = this;
        document.body.appendChild(element);
        this.focus();

        // One delegated click listener for the buttons (see header
        // comment). Async actions are fire-and-forget; a rejection is
        // logged, not swallowed silently.
        element.addEventListener("click", (e) => {
            const button = (e.target as HTMLElement).closest("button[data-modal-button]") as HTMLElement | null;
            if (!button) return;
            const fn = (buttons[Number(button.dataset.modalButton)] as ModalButton).action;
            if (typeof fn === "function") {
                const result = fn() as { catch?: (onRejected: (err: unknown) => void) => unknown } | undefined;
                if (result && typeof result.catch === "function") {
                    result.catch((err) => console.warn(err));
                }
            }
        });

        // Allow dragging the modal around
        const draggedModal = document.getElementById(`modal_${this.id}`) as DraggedModal;
        const dragTarget = document.querySelector(`div#modal_${this.id} > h1:first-child`) as HTMLElement;

        draggedModal.zindex = draggedModal.getAttribute("style");

        // Wait for correct rendering of medias and such before calculating rect size
        setTimeout(() => {
            const rect = draggedModal.getBoundingClientRect();
            draggedModal.posX = rect.left;
            draggedModal.posY = rect.top;
        }, 500);

        // Mouse
        function modalMousedownHandler(e: MouseEvent): void {
            draggedModal.lastMouseX = e.clientX;
            draggedModal.lastMouseY = e.clientY;

            draggedModal.setAttribute(
                "style",
                `${draggedModal.zindex}background: rgba(var(--color_r), var(--color_g), var(--color_b), 0.5);left: ${draggedModal.posX}px;top: ${draggedModal.posY}px;`
            );

            window.addEventListener("mousemove", modalMousemoveHandler);
            window.addEventListener("mouseup", modalMouseupHandler);
        }
        function modalMousemoveHandler(e: MouseEvent): void {
            draggedModal.posX = draggedModal.posX + (e.clientX - draggedModal.lastMouseX);
            draggedModal.posY = draggedModal.posY + (e.clientY - draggedModal.lastMouseY);
            draggedModal.lastMouseX = e.clientX;
            draggedModal.lastMouseY = e.clientY;

            draggedModal.setAttribute(
                "style",
                `${draggedModal.zindex}background: rgba(var(--color_r), var(--color_g), var(--color_b), 0.5);left: ${draggedModal.posX}px;top: ${draggedModal.posY}px;`
            );
        }
        function modalMouseupHandler(): void {
            window.removeEventListener("mousemove", modalMousemoveHandler);
            draggedModal.setAttribute(
                "style",
                `${draggedModal.zindex}left: ${draggedModal.posX}px;top: ${draggedModal.posY}px;`
            );

            window.removeEventListener("mouseup", modalMouseupHandler);
        }
        dragTarget.addEventListener("mousedown", modalMousedownHandler);

        // Touch
        function modalTouchstartHandler(e: TouchEvent): void {
            draggedModal.lastMouseX = (e.changedTouches[0] as Touch).clientX;
            draggedModal.lastMouseY = (e.changedTouches[0] as Touch).clientY;

            draggedModal.setAttribute(
                "style",
                `${draggedModal.zindex}background: rgba(var(--color_r), var(--color_g), var(--color_b), 0.5);left: ${draggedModal.posX}px;top: ${draggedModal.posY}px;`
            );

            window.addEventListener("touchmove", modalTouchmoveHandler);
            window.addEventListener("touchend", modalTouchendHandler);
        }
        function modalTouchmoveHandler(e: TouchEvent): void {
            draggedModal.posX = draggedModal.posX + ((e.changedTouches[0] as Touch).clientX - draggedModal.lastMouseX);
            draggedModal.posY = draggedModal.posY + ((e.changedTouches[0] as Touch).clientY - draggedModal.lastMouseY);
            draggedModal.lastMouseX = (e.changedTouches[0] as Touch).clientX;
            draggedModal.lastMouseY = (e.changedTouches[0] as Touch).clientY;

            draggedModal.setAttribute(
                "style",
                `${draggedModal.zindex}background: rgba(var(--color_r), var(--color_g), var(--color_b), 0.5);left: ${draggedModal.posX}px;top: ${draggedModal.posY}px;`
            );
        }
        function modalTouchendHandler(): void {
            window.removeEventListener("touchmove", modalTouchmoveHandler);
            draggedModal.setAttribute(
                "style",
                `${draggedModal.zindex}left: ${draggedModal.posX}px;top: ${draggedModal.posY}px;`
            );

            window.removeEventListener("touchend", modalTouchendHandler);
        }
        dragTarget.addEventListener("touchstart", modalTouchstartHandler);
    }

    close(): void {
        const modalElement = document.getElementById("modal_" + this.id) as HTMLElement;
        modalElement.setAttribute("class", "modal_popup " + this.type + " blink");
        window.audioManager.denied.play();
        setTimeout(() => {
            modalElement.remove();
            delete window.modals[this.id];
        }, 100);

        if (typeof this.onclose === "function") {
            this.onclose();
        }
    }

    focus(): void {
        const modalElement = document.getElementById("modal_" + this.id) as HTMLElement;
        modalElement.setAttribute("class", this.classes + " focus");
        Object.keys(window.modals).forEach((id) => {
            if (id === this.id) return;
            window.modals[id].unfocus();
        });
    }

    unfocus(): void {
        const modalElement = document.getElementById("modal_" + this.id) as HTMLElement;
        modalElement.setAttribute("class", this.classes);
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `Modal` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.Modal = Modal;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        Modal,
    };
}
