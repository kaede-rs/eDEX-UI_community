<script lang="ts">
    // Svelte port of src/classes/keyboard.class.ts. Markup, class
    // strings, dataset attributes, handler-property assignment and
    // press logic are kept identical to the class version; global
    // CSS (assets/css/keyboard.css) is untouched and there is no
    // style block. The parent fetches the layout first (see
    // loadKeyboardLayout in keyboardState.ts, en-US fallback) and
    // passes it in, preserving the old Keyboard.create await
    // semantics before the reveal animation. window.keyboard
    // should point at keyboardApi from keyboardState.ts.
    import { onDestroy } from "svelte";
    import {
        DIACRITIC_TABLES,
        keyboardApi,
        type KeyElement,
        type KeyObj,
        type KeyboardLayout,
        type Shortcut,
    } from "./keyboardState.js";

    interface KeyboardWindow {
        shortcuts: Shortcut[];
        term: Array<{ term: { focus: () => void }; write: (s: string) => void; writelr: (s: string) => void }>;
        currentTerm: number;
        audioManager: Record<string, { play: () => void }>;
        useAppShortcut: (action: string) => void;
        passwordMode: string;
    }
    const w = window as unknown as KeyboardWindow;

    let {
        layout,
        initialStyle = "opacity:0; width: 0px; overflow: hidden;",
    }: { layout: KeyboardLayout; initialStyle?: string } = $props();

    const ctrlseq = [
        "",
        "\u001b",
        "\u001c",
        "\u001d",
        "\u001e",
        "\u001f",
        "\u0011",
        "\u0017",
        "\u0012",
        "\u0012",
        "\u0019",
        "\u0015",
        "\u0010",
        "\u0001",
        "\u0013",
        "\u0004",
        "\u0006",
        "\u001a",
        "\u0018",
        "\u0003",
        "\u0016",
        "\u0002",
    ];

    let container: HTMLElement;

    export function detach(): void {
        keyboardApi.linkedToTerm = false;
    }
    export function attach(): void {
        keyboardApi.linkedToTerm = true;
    }
    export function getContainer(): HTMLElement {
        return container;
    }
    export function isLinkedToTerm(): boolean {
        return keyboardApi.linkedToTerm;
    }

    // Build arrays for enabling keyboard shortcuts
    const _shortcuts: Record<string, Shortcut[]> = {
        CtrlAltShift: [],
        CtrlAlt: [],
        CtrlShift: [],
        AltShift: [],
        Ctrl: [],
        Alt: [],
        Shift: [],
    };
    w.shortcuts.forEach((scut: Shortcut) => {
        const cut = Object.assign({}, scut);
        const mods = cut.trigger.split("+");
        cut.trigger = mods.pop() as string;

        const order = ["Ctrl", "Alt", "Shift"];
        mods.sort((a: string, b: string) => {
            return order.indexOf(a) - order.indexOf(b);
        });

        const cat = mods.join("");

        if (cut.type === "app" && cut.action === "TAB_X" && cut.trigger === "X") {
            for (let i = 1; i <= 5; i++) {
                const ncut = Object.assign({}, cut);
                ncut.trigger = `${i}`;
                ncut.action = `TAB_${i}`;
                _shortcuts[cat]!.push(ncut);
            }
        } else {
            _shortcuts[cat]!.push(cut);
        }
    });

    // Parse keymap into render-ready rows. The class version
    // mutated keyObj in place (icon name slice, CTRLSEQ replace);
    // here the same transforms run on a clone so the layout prop
    // is not modified.
    type PreparedKey = {
        kind: "spacebar" | "enter" | "icon" | "normal";
        name: string;
        altshift_name: string;
        fn_name: string;
        alt_name: string;
        shift_name: string;
        icon: string;
        datasetAttrs: Record<string, string>;
    };

    function iconSvg(name: string): string {
        switch (name) {
            case "ARROW_UP":
                return `<svg viewBox="0 0 24.00 24.00"><path fill-opacity="1" d="m12.00004 7.99999 4.99996 5h-2.99996v4.00001h-4v-4.00001h-3z"/><path stroke-linejoin="round" fill-opacity="0.65" d="m4 3h16c1.1046 0 1-0.10457 1 1v16c0 1.1046 0.1046 1-1 1h-16c-1.10457 0-1 0.1046-1-1v-16c0-1.10457-0.10457-1 1-1zm0 1v16h16v-16z"/></svg>`;
            case "ARROW_LEFT":
                return `<svg viewBox="0 0 24.00 24.00"><path fill-opacity="1" d="m7.500015 12.499975 5-4.99996v2.99996h4.00001v4h-4.00001v3z"/><path stroke-linejoin="round" fill-opacity="0.65" d="m4 3h16c1.1046 0 1-0.10457 1 1v16c0 1.1046 0.1046 1-1 1h-16c-1.10457 0-1 0.1046-1-1v-16c0-1.10457-0.10457-1 1-1zm0 1v16h16v-16z"/></svg>`;
            case "ARROW_DOWN":
                return `<svg viewBox="0 0 24.00 24.00"><path fill-opacity="1" d="m12 17-4.99996-5h2.99996v-4.00001h4v4.00001h3z"/><path stroke-linejoin="round" fill-opacity="0.65" d="m4 3h16c1.1046 0 1-0.10457 1 1v16c0 1.1046 0.1046 1-1 1h-16c-1.10457 0-1 0.1046-1-1v-16c0-1.10457-0.10457-1 1-1zm0 1v16h16v-16z"/></svg>`;
            case "ARROW_RIGHT":
                return `<svg viewBox="0 0 24.00 24.00"><path fill-opacity="1" d="m16.500025 12.500015-5 4.99996v-2.99996h-4.00001v-4h4.00001v-3z"/><path stroke-linejoin="round" fill-opacity="0.65" d="m4 3h16c1.1046 0 1-0.10457 1 1v16c0 1.1046 0.1046 1-1 1h-16c-1.10457 0-1 0.1046-1-1v-16c0-1.10457-0.10457-1 1-1zm0 1v16h16v-16z"/></svg>`;
            default:
                return `<svg viewBox="0 0 24.00 24.00"><path fill="#ff0000" fill-opacity="1" d="M 8.27125,2.9978L 2.9975,8.27125L 2.9975,15.7275L 8.27125,21.0012L 15.7275,21.0012C 17.485,19.2437 21.0013,15.7275 21.0013,15.7275L 21.0013,8.27125L 15.7275,2.9978M 9.10125,5L 14.9025,5L 18.9988,9.10125L 18.9988,14.9025L 14.9025,18.9988L 9.10125,18.9988L 5,14.9025L 5,9.10125M 9.11625,7.705L 7.705,9.11625L 10.5912,12.0025L 7.705,14.8825L 9.11625,16.2937L 12.0025,13.4088L 14.8825,16.2937L 16.2938,14.8825L 13.4087,12.0025L 16.2938,9.11625L 14.8825,7.705L 12.0025,10.5913"/></svg>`;
        }
    }

    function prepareKey(raw: KeyObj): PreparedKey {
        const keyObj: KeyObj = { ...raw };
        let kind: PreparedKey["kind"] = "normal";
        if (keyObj.cmd === " ") {
            kind = "spacebar";
        } else if (keyObj.cmd === "\r") {
            kind = "enter";
        }
        let icon = "";
        if ((keyObj.name as string).startsWith("ESCAPED|-- ICON: ")) {
            keyObj.name = (keyObj.name as string).slice(17);
            icon = iconSvg(keyObj.name);
            kind = "icon";
        }
        const datasetAttrs: Record<string, string> = {};
        Object.keys(keyObj).forEach((property) => {
            for (let i = 1; i < ctrlseq.length; i++) {
                keyObj[property] = keyObj[property]!.replace("~~~CTRLSEQ" + i + "~~~", ctrlseq[i] as string);
            }
            if (property.endsWith("cmd")) {
                datasetAttrs["data-" + property] = keyObj[property] as string;
            }
        });
        return {
            kind,
            name: keyObj.name || "",
            altshift_name: keyObj.altshift_name || "",
            fn_name: keyObj.fn_name || "",
            alt_name: keyObj.alt_name || "",
            shift_name: keyObj.shift_name || "",
            icon,
            datasetAttrs,
        };
    }

    // Layout is fixed per mount; remakeKeyboard remounts.
    // svelte-ignore state_referenced_locally -- layout snapshot at mount; remake remounts the component
    const rows = Object.keys(layout).map((row) => ({
        name: row,
        keys: layout[row]!.map(prepareKey),
    }));

    // Handler-property assignment identical to the class version:
    // touch/blur handlers invoke key.onmousedown/onmouseup
    // directly, so these must stay properties, not listeners.
    function bindKey(node: HTMLElement, key: PreparedKey) {
        const el = node as KeyElement;
        if (key.kind === "enter") {
            // The enter key is divided in two dom elements, so we
            // bind their animations here. Queried lazily (the
            // class version captured the NodeList after building
            // all keys; same set either way).
            const enterElements = () => document.querySelectorAll(".keyboard_enter");
            el.onmousedown = (e) => {
                pressKey(el);
                el.holdTimeout = setTimeout(() => {
                    el.holdInterval = setInterval(() => {
                        pressKey(el);
                    }, 70);
                }, 400);

                enterElements().forEach((k) => {
                    k.setAttribute("class", "keyboard_key active keyboard_enter");
                });

                // Keep focus on the terminal
                if (keyboardApi.linkedToTerm) w.term[w.currentTerm]!.term.focus();
                if (container.dataset.passwordMode === "false") w.audioManager.granted!.play();
                e.preventDefault();
            };
            el.onmouseup = () => {
                clearTimeout(el.holdTimeout);
                clearInterval(el.holdInterval);

                enterElements().forEach((k) => {
                    k.setAttribute("class", "keyboard_key blink keyboard_enter");
                });
                setTimeout(() => {
                    enterElements().forEach((k) => {
                        k.setAttribute("class", "keyboard_key keyboard_enter");
                    });
                }, 100);
            };
        } else {
            el.onmousedown = (e) => {
                if (/^ESCAPED\|-- (CTRL|SHIFT|ALT){1}.*/.test(el.dataset.cmd as string)) {
                    const cmd = (el.dataset.cmd as string).slice(11);
                    if (cmd.startsWith("CTRL")) {
                        container.dataset.isCtrlOn = "true";
                    }
                    if (cmd.startsWith("SHIFT")) {
                        container.dataset.isShiftOn = "true";
                    }
                    if (cmd.startsWith("ALT")) {
                        container.dataset.isAltOn = "true";
                    }
                } else {
                    el.holdTimeout = setTimeout(() => {
                        el.holdInterval = setInterval(() => {
                            pressKey(el);
                        }, 70);
                    }, 400);
                    pressKey(el);
                }

                // Keep focus on the terminal
                if (keyboardApi.linkedToTerm) w.term[w.currentTerm]!.term.focus();
                if (container.dataset.passwordMode === "false") w.audioManager.stdin!.play();
                e.preventDefault();
            };
            el.onmouseup = () => {
                if (/^ESCAPED\|-- (CTRL|SHIFT|ALT){1}.*/.test(el.dataset.cmd as string)) {
                    const cmd = (el.dataset.cmd as string).slice(11);
                    if (cmd.startsWith("CTRL")) {
                        container.dataset.isCtrlOn = "false";
                    }
                    if (cmd.startsWith("SHIFT")) {
                        container.dataset.isShiftOn = "false";
                    }
                    if (cmd.startsWith("ALT")) {
                        container.dataset.isAltOn = "false";
                    }
                } else {
                    clearTimeout(el.holdTimeout);
                    clearInterval(el.holdInterval);
                }

                el.setAttribute("class", "keyboard_key blink");
                setTimeout(() => {
                    el.setAttribute("class", "keyboard_key");
                }, 100);
            };
        }

        // See #229
        el.onmouseleave = () => {
            clearTimeout(el.holdTimeout);
            clearInterval(el.holdInterval);
        };

        return {
            destroy() {
                clearTimeout(el.holdTimeout);
                clearInterval(el.holdInterval);
                el.onmousedown = null;
                el.onmouseup = null;
                el.onmouseleave = null;
            },
        };
    }

    // Bind actual keyboard actions to on-screen animations (for
    // use without a touchscreen)
    function findKey(e: KeyboardEvent) {
        // Fix incorrect querySelector error
        let physkey: string;
        e.key === '"' ? (physkey = `\\"`) : (physkey = e.key);

        // Find basic keys (typically letters, upper and lower-case)
        let key: Element | NodeListOf<Element> | null = document.querySelector(
            'div.keyboard_key[data-cmd="' + physkey + '"]'
        );
        if (key === null) key = document.querySelector('div.keyboard_key[data-shift_cmd="' + physkey + '"]');

        // Find special keys (shift, control, arrows, etc.)
        if (key === null && e.code === "ShiftLeft")
            key = document.querySelector('div.keyboard_key[data-cmd="ESCAPED|-- SHIFT: LEFT"]');
        if (key === null && e.code === "ShiftRight")
            key = document.querySelector('div.keyboard_key[data-cmd="ESCAPED|-- SHIFT: RIGHT"]');
        if (key === null && e.code === "ControlLeft")
            key = document.querySelector('div.keyboard_key[data-cmd="ESCAPED|-- CTRL: LEFT"]');
        if (key === null && e.code === "ControlRight")
            key = document.querySelector('div.keyboard_key[data-cmd="ESCAPED|-- CTRL: RIGHT"]');
        if (key === null && e.code === "AltLeft")
            key = document.querySelector('div.keyboard_key[data-cmd="ESCAPED|-- FN: ON"]');
        if (key === null && e.code === "AltRight")
            key = document.querySelector('div.keyboard_key[data-cmd="ESCAPED|-- ALT: RIGHT"]');
        if (key === null && e.code === "CapsLock")
            key = document.querySelector('div.keyboard_key[data-cmd="ESCAPED|-- CAPSLCK: ON"]');
        if (key === null && e.code === "Escape") key = document.querySelector('div.keyboard_key[data-cmd="\u001b"]');
        if (key === null && e.code === "Backspace") key = document.querySelector('div.keyboard_key[data-cmd="\b"]');
        if (key === null && e.code === "ArrowUp") key = document.querySelector('div.keyboard_key[data-cmd="\u001bOA"]');
        if (key === null && e.code === "ArrowLeft")
            key = document.querySelector('div.keyboard_key[data-cmd="\u001bOD"]');
        if (key === null && e.code === "ArrowDown")
            key = document.querySelector('div.keyboard_key[data-cmd="\u001bOB"]');
        if (key === null && e.code === "ArrowRight")
            key = document.querySelector('div.keyboard_key[data-cmd="\u001bOC"]');
        if (key === null && e.code === "Enter") key = document.querySelectorAll("div.keyboard_key.keyboard_enter");

        // Find "rare" keys (ctrl and alt symbols)
        if (key === null) key = document.querySelector('div.keyboard_key[data-ctrl_cmd="' + e.key + '"]');
        if (key === null) key = document.querySelector('div.keyboard_key[data-alt_cmd="' + e.key + '"]');

        return key;
    }

    export function keydownHandler(e: KeyboardEvent): void {
        // See #330
        if (e.getModifierState("AltGraph") && e.code === "AltRight") {
            document
                .querySelector('div.keyboard_key[data-cmd="ESCAPED|-- CTRL: LEFT"]')!
                .setAttribute("class", "keyboard_key");
        }

        // See #440
        if (e.code === "ControlLeft" || e.code === "ControlRight")
            container.dataset.isCtrlOn = "true";
        if (e.code === "ShiftLeft" || e.code === "ShiftRight")
            container.dataset.isShiftOn = "true";
        if (e.code === "AltLeft" || e.code === "AltRight") container.dataset.isAltOn = "true";
        if (e.code === "CapsLock" && container.dataset.isCapsLckOn !== "true")
            container.dataset.isCapsLckOn = "true";
        if (e.code === "CapsLock" && container.dataset.isCapsLckOn === "true")
            container.dataset.isCapsLckOn = "false";

        const key = findKey(e);
        if (key === null) return;
        if ((key as NodeListOf<Element>).length) {
            (key as NodeListOf<Element>).forEach((enterElement) => {
                enterElement.setAttribute("class", "keyboard_key active keyboard_enter");
            });
        } else {
            (key as Element).setAttribute("class", "keyboard_key active");
        }

        // See #516
        if (
            e.repeat === false ||
            (e.repeat === true &&
                !e.code.startsWith("Shift") &&
                !e.code.startsWith("Alt") &&
                !e.code.startsWith("Control") &&
                !e.code.startsWith("Caps"))
        ) {
            if (container.dataset.passwordMode === "false") w.audioManager.stdin!.play();
        }
    }

    function keyupHandler(e: KeyboardEvent): void {
        // See #330
        if (e.key === "Control" && e.getModifierState("AltGraph")) return;

        // See #440
        if (e.code === "ControlLeft" || e.code === "ControlRight")
            container.dataset.isCtrlOn = "false";
        if (e.code === "ShiftLeft" || e.code === "ShiftRight")
            container.dataset.isShiftOn = "false";
        if (e.code === "AltLeft" || e.code === "AltRight") container.dataset.isAltOn = "false";

        const key = findKey(e);
        if (key === null) return;
        if ((key as NodeListOf<Element>).length) {
            (key as NodeListOf<Element>).forEach((enterElement) => {
                enterElement.setAttribute("class", "keyboard_key blink keyboard_enter");
            });
            setTimeout(() => {
                (key as NodeListOf<Element>).forEach((enterElement) => {
                    enterElement.setAttribute("class", "keyboard_key keyboard_enter");
                });
            }, 100);
        } else {
            (key as Element).setAttribute("class", "keyboard_key blink");
            setTimeout(() => {
                (key as Element).setAttribute("class", "keyboard_key");
            }, 100);
        }

        if (container.dataset.passwordMode === "false" && e.key === "Enter") w.audioManager.granted!.play();
    }

    function blurHandler(): void {
        document.querySelectorAll("div.keyboard_key.active").forEach((key) => {
            key.setAttribute("class", (key.getAttribute("class") as string).replace("active", ""));
            (key as KeyElement).onmouseup!({
                preventDefault: () => {
                    return true;
                },
            });
        });
    }

    // Tactile multi-touch support (#100)
    function touchStartHandler(e: TouchEvent): void {
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
            let key = (e.changedTouches[i]!.target as HTMLElement).parentElement as HTMLElement;
            if (key.tagName === "svg") key = key.parentElement as HTMLElement;
            if ((key.getAttribute("class") as string).startsWith("keyboard_key")) {
                key.setAttribute("class", (key.getAttribute("class") as string) + " active");
                (key as KeyElement).onmousedown!({
                    preventDefault: () => {
                        return true;
                    },
                });
            } else {
                key = e.changedTouches[i]!.target as HTMLElement;
                if ((key.getAttribute("class") as string).startsWith("keyboard_key")) {
                    key.setAttribute("class", (key.getAttribute("class") as string) + " active");
                    (key as KeyElement).onmousedown!({
                        preventDefault: () => {
                            return true;
                        },
                    });
                }
            }
        }
    }
    function dropKeyTouchHandler(e: TouchEvent): void {
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
            let key = (e.changedTouches[i]!.target as HTMLElement).parentElement as HTMLElement;
            if (key.tagName === "svg") key = key.parentElement as HTMLElement;
            if ((key.getAttribute("class") as string).startsWith("keyboard_key")) {
                key.setAttribute("class", (key.getAttribute("class") as string).replace("active", ""));
                (key as KeyElement).onmouseup!({
                    preventDefault: () => {
                        return true;
                    },
                });
            } else {
                key = e.changedTouches[i]!.target as HTMLElement;
                if ((key.getAttribute("class") as string).startsWith("keyboard_key")) {
                    key.setAttribute("class", (key.getAttribute("class") as string).replace("active", ""));
                    (key as KeyElement).onmouseup!({
                        preventDefault: () => {
                            return true;
                        },
                    });
                }
            }
        }
    }

    function setup(node: HTMLElement) {
        container = node;
        // setAttribute (not Svelte's set_style) so the style
        // string stays byte-identical to the class version's.
        node.setAttribute("style", initialStyle);
        keyboardApi.container = node;
        keyboardApi.linkedToTerm = true;
        keyboardApi.togglePasswordMode = togglePasswordMode;
        keyboardApi.pressKey = pressKey;
        keyboardApi.keydownHandler = keydownHandler;

        node.addEventListener("touchstart", touchStartHandler);
        node.addEventListener("touchend", dropKeyTouchHandler);
        node.addEventListener("touchcancel", dropKeyTouchHandler);

        document.onkeydown = keydownHandler;
        document.onkeyup = keyupHandler;
        window.addEventListener("blur", blurHandler);

        return {
            destroy() {
                node.removeEventListener("touchstart", touchStartHandler);
                node.removeEventListener("touchend", dropKeyTouchHandler);
                node.removeEventListener("touchcancel", dropKeyTouchHandler);
                window.removeEventListener("blur", blurHandler);
                if (document.onkeydown === keydownHandler) document.onkeydown = null;
                if (document.onkeyup === keyupHandler) document.onkeyup = null;
            },
        };
    }

    onDestroy(() => {
        // Hold timers are cleared by each bindKey action destroy;
        // listeners by the setup action destroy.
    });

    export function pressKey(key: KeyElement): boolean | undefined {
        let cmd = key.dataset.cmd || "";

        // Keyboard shortcuts
        let shortcutsCat = "";
        if (container.dataset.isCtrlOn === "true") shortcutsCat += "Ctrl";
        if (container.dataset.isAltOn === "true") shortcutsCat += "Alt";
        if (container.dataset.isShiftOn === "true") shortcutsCat += "Shift";

        let shortcutsTriggered = false;

        if (shortcutsCat.length > 1) {
            _shortcuts[shortcutsCat]!.forEach((cut) => {
                if (!cut.enabled) return;

                const trig = cut.trigger
                    .toLowerCase()
                    .replace("plus", "+")
                    .replace("space", " ")
                    .replace("tab", "\t")
                    .replace(/backspace|delete/, "\b")
                    .replace(/esc|escape/, ctrlseq[1] as string)
                    .replace(/return|enter/, "\r");

                if (cmd !== trig) return;

                if (cut.type === "app") {
                    w.useAppShortcut(cut.action);
                    shortcutsTriggered = true;
                } else if (cut.type === "shell") {
                    const fn = cut.linebreak ? "writelr" : "write";
                    w.term[w.currentTerm]![fn](cut.action);
                } else {
                    console.warn(`${cut.trigger} has unknown type`);
                }
            });
        }

        if (shortcutsTriggered) return;

        // Modifiers
        if (
            (container.dataset.isShiftOn === "true" && key.dataset.shift_cmd) ||
            (container.dataset.isCapsLckOn === "true" && key.dataset.shift_cmd)
        )
            cmd = key.dataset.shift_cmd as string;
        if (container.dataset.isCapsLckOn === "true" && key.dataset.capslck_cmd)
            cmd = key.dataset.capslck_cmd as string;
        if (container.dataset.isCtrlOn === "true" && key.dataset.ctrl_cmd) cmd = key.dataset.ctrl_cmd as string;
        if (container.dataset.isAltOn === "true" && key.dataset.alt_cmd) cmd = key.dataset.alt_cmd as string;
        if (
            container.dataset.isAltOn === "true" &&
            container.dataset.isShiftOn === "true" &&
            key.dataset.altshift_cmd
        )
            cmd = key.dataset.altshift_cmd as string;
        if (container.dataset.isFnOn === "true" && key.dataset.fn_cmd) cmd = key.dataset.fn_cmd as string;
        if (container.dataset.isNextCircum === "true") {
            cmd = compose("addCircum", cmd);
            container.dataset.isNextCircum = "false";
        }
        if (container.dataset.isNextTrema === "true") {
            cmd = compose("addTrema", cmd);
            container.dataset.isNextTrema = "false";
        }
        if (container.dataset.isNextAcute === "true") {
            cmd = compose("addAcute", cmd);
            container.dataset.isNextAcute = "false";
        }
        if (container.dataset.isNextGrave === "true") {
            cmd = compose("addGrave", cmd);
            container.dataset.isNextGrave = "false";
        }
        if (container.dataset.isNextCaron === "true") {
            cmd = compose("addCaron", cmd);
            container.dataset.isNextCaron = "false";
        }
        if (container.dataset.isNextBar === "true") {
            cmd = compose("addBar", cmd);
            container.dataset.isNextBar = "false";
        }
        if (container.dataset.isNextBreve === "true") {
            cmd = compose("addBreve", cmd);
            container.dataset.isNextBreve = "false";
        }
        if (container.dataset.isNextTilde === "true") {
            cmd = compose("addTilde", cmd);
            container.dataset.isNextTilde = "false";
        }
        if (container.dataset.isNextMacron === "true") {
            cmd = compose("addMacron", cmd);
            container.dataset.isNextMacron = "false";
        }
        if (container.dataset.isNextCedilla === "true") {
            cmd = compose("addCedilla", cmd);
            // Preserved from the class version: this stays "true"
            // (every other composition flag resets to "false").
            container.dataset.isNextCedilla = "true";
        }
        if (container.dataset.isNextOverring === "true") {
            cmd = compose("addOverring", cmd);
            container.dataset.isNextOverring = "false";
        }
        if (container.dataset.isNextGreek === "true") {
            cmd = compose("toGreek", cmd);
            container.dataset.isNextGreek = "false";
        }
        if (container.dataset.isNextIotasub === "true") {
            cmd = compose("addIotasub", cmd);
            container.dataset.isNextIotasub = "false";
        }

        // Escaped commands
        if (cmd.startsWith("ESCAPED|-- ")) {
            cmd = cmd.slice(11);
            switch (cmd) {
                case "CAPSLCK: ON":
                    container.dataset.isCapsLckOn = "true";
                    return true;
                case "CAPSLCK: OFF":
                    container.dataset.isCapsLckOn = "false";
                    return true;
                case "FN: ON":
                    container.dataset.isFnOn = "true";
                    return true;
                case "FN: OFF":
                    container.dataset.isFnOn = "false";
                    return true;
                case "CIRCUM":
                    container.dataset.isNextCircum = "true";
                    return true;
                case "TREMA":
                    container.dataset.isNextTrema = "true";
                    return true;
                case "ACUTE":
                    container.dataset.isNextAcute = "true";
                    return true;
                case "GRAVE":
                    container.dataset.isNextGrave = "true";
                    return true;
                case "CARON":
                    container.dataset.isNextCaron = "true";
                    return true;
                case "BAR":
                    container.dataset.isNextBar = "true";
                    return true;
                case "BREVE":
                    container.dataset.isNextBreve = "true";
                    return true;
                case "TILDE":
                    container.dataset.isNextTilde = "true";
                    return true;
                case "MACRON":
                    container.dataset.isNextMacron = "true";
                    return true;
                case "CEDILLA":
                    container.dataset.isNextCedilla = "true";
                    return true;
                case "OVERRING":
                    container.dataset.isNextOverring = "true";
                    return true;
                case "GREEK":
                    container.dataset.isNextGreek = "true";
                    return true;
                case "IOTASUB":
                    container.dataset.isNextIotasub = "true";
                    return true;
            }
        }

        if (cmd === "\n") {
            if (keyboardApi.linkedToTerm) {
                w.term[w.currentTerm]!.writelr("");
            } else {
                (document.activeElement as HTMLElement).dispatchEvent(new CustomEvent("change", { detail: "enter" }));
            }
            return true;
        }

        if (keyboardApi.linkedToTerm) {
            w.term[w.currentTerm]!.write(cmd);
        } else {
            let isDelete = false;
            const activeElement = document.activeElement as HTMLInputElement;
            if (typeof activeElement.value !== "undefined") {
                switch (cmd) {
                    case "\b":
                        activeElement.value = activeElement.value.slice(0, -1);
                        isDelete = true;
                        break;
                    case "\u001bOD":
                        activeElement.selectionStart = (activeElement.selectionStart as number) - 1;
                        activeElement.selectionEnd = activeElement.selectionStart;
                        break;
                    case "\u001bOC":
                        activeElement.selectionEnd = (activeElement.selectionEnd as number) + 1;
                        activeElement.selectionStart = activeElement.selectionEnd;
                        break;
                    default:
                        if (ctrlseq.indexOf(cmd.slice(0, 1)) !== -1) {
                            // Prevent trying to write other control sequences
                        } else {
                            activeElement.value = activeElement.value + cmd;
                        }
                }
            }
            // Emulate oninput events
            activeElement.dispatchEvent(new CustomEvent("input", { detail: isDelete ? "delete" : "insert" }));
            activeElement.focus();
        }
    }

    export function togglePasswordMode(): string {
        let d = container.dataset.passwordMode as string;
        d === "true" ? (d = "false") : (d = "true");
        container.dataset.passwordMode = d;
        w.passwordMode = d;
        return d;
    }

    function compose(table: keyof typeof DIACRITIC_TABLES, char: string): string {
        const t = DIACRITIC_TABLES[table];
        return t.has(char) ? (t.get(char) as string) : char;
    }
    export function addCircum(char: string): string {
        return compose("addCircum", char);
    }
    export function addTrema(char: string): string {
        return compose("addTrema", char);
    }
    export function addAcute(char: string): string {
        return compose("addAcute", char);
    }
    export function addGrave(char: string): string {
        return compose("addGrave", char);
    }
    export function addCaron(char: string): string {
        return compose("addCaron", char);
    }
    export function addBar(char: string): string {
        return compose("addBar", char);
    }
    export function addBreve(char: string): string {
        return compose("addBreve", char);
    }
    export function addTilde(char: string): string {
        return compose("addTilde", char);
    }
    export function addMacron(char: string): string {
        return compose("addMacron", char);
    }
    export function addCedilla(char: string): string {
        return compose("addCedilla", char);
    }
    export function addOverring(char: string): string {
        return compose("addOverring", char);
    }
    export function toGreek(char: string): string {
        return compose("toGreek", char);
    }
    export function addIotasub(char: string): string {
        return compose("addIotasub", char);
    }
</script>

<section id="keyboard" style="opacity:0; width: 0px; overflow: hidden;" data-is-shift-on="false" data-is-caps-lck-on="false" data-is-alt-on="false" data-is-ctrl-on="false" data-is-fn-on="false" data-password-mode="false" use:setup>{#each rows as row (row.name)}<div class="keyboard_row" id={row.name}>{#each row.keys as key}{#if key.kind === "spacebar"}<div class="keyboard_key" id="keyboard_spacebar" {...key.datasetAttrs} use:bindKey={key}></div>{:else if key.kind === "enter"}<div class="keyboard_key keyboard_enter" {...key.datasetAttrs} use:bindKey={key}><h1>{key.name}</h1></div>{:else if key.kind === "icon"}<div class="keyboard_key" {...key.datasetAttrs} use:bindKey={key}>{@html key.icon}</div>{:else}<div class="keyboard_key" {...key.datasetAttrs} use:bindKey={key}>{"\n                        "}<h5>{key.altshift_name}</h5>{"\n                        "}<h4>{key.fn_name}</h4>{"\n                        "}<h3>{key.alt_name}</h3>{"\n                        "}<h2>{key.shift_name}</h2>{"\n                        "}<h1>{key.name}</h1></div>{/if}{/each}</div>{/each}</section>
