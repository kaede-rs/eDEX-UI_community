declare global {
    interface Window {
        Keyboard: typeof Keyboard;
        useAppShortcut: (action: string) => void;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

type KeyObj = Record<string, string>;
type KeyboardLayout = Record<string, KeyObj[]>;
type Shortcut = {
    trigger: string;
    type: string;
    action: string;
    enabled?: boolean;
    linebreak?: boolean;
};
// Key elements carry their hold timers as expando properties; the
// touch/blur handlers invoke onmousedown/onmouseup with a synthetic
// { preventDefault } event, hence the narrowed handler signatures.
type KeyElement = Omit<HTMLElement, "onmousedown" | "onmouseup"> & {
    holdTimeout?: ReturnType<typeof setTimeout>;
    holdInterval?: ReturnType<typeof setInterval>;
    onmousedown: ((e: { preventDefault: () => unknown }) => void) | null;
    onmouseup: ((e: { preventDefault: () => unknown }) => void) | null;
};

// Diacritic/Greek composition tables: input char -> composed char.
// Unmapped input (including multi-char and non-string) is returned
// unchanged. Parity with the original switch implementations is
// pinned exhaustively by tests/unit/keyboardDiacritics.test.mjs.
const DIACRITIC_TABLES = {
    addCircum: new Map([
        ["0", "⁰"],
        ["1", "¹"],
        ["2", "²"],
        ["3", "³"],
        ["4", "⁴"],
        ["5", "⁵"],
        ["6", "⁶"],
        ["7", "⁷"],
        ["8", "⁸"],
        ["9", "⁹"],
        ["A", "Â"],
        ["C", "Ĉ"],
        ["E", "Ê"],
        ["G", "Ĝ"],
        ["H", "Ĥ"],
        ["I", "Î"],
        ["J", "Ĵ"],
        ["O", "Ô"],
        ["S", "Ŝ"],
        ["U", "Û"],
        ["W", "Ŵ"],
        ["Y", "Ŷ"],
        ["Z", "Ẑ"],
        ["a", "â"],
        ["c", "ĉ"],
        ["e", "ê"],
        ["g", "ĝ"],
        ["h", "ĥ"],
        ["i", "î"],
        ["j", "ĵ"],
        ["o", "ô"],
        ["s", "ŝ"],
        ["u", "û"],
        ["w", "ŵ"],
        ["y", "ŷ"],
        ["z", "ẑ"],
    ]),
    addTrema: new Map([
        ["A", "Ä"],
        ["E", "Ë"],
        ["H", "Ḧ"],
        ["I", "Ï"],
        ["O", "Ö"],
        ["U", "Ü"],
        ["W", "Ẅ"],
        ["X", "Ẍ"],
        ["Y", "Ÿ"],
        ["a", "ä"],
        ["e", "ë"],
        ["h", "ḧ"],
        ["i", "ï"],
        ["o", "ö"],
        ["t", "ẗ"],
        ["u", "ü"],
        ["w", "ẅ"],
        ["x", "ẍ"],
        ["y", "ÿ"],
    ]),
    addAcute: new Map([
        ["A", "Á"],
        ["C", "Ć"],
        ["G", "Ǵ"],
        ["I", "Í"],
        ["J", "J́"],
        ["K", "Ḱ"],
        ["L", "Ĺ"],
        ["M", "Ḿ"],
        ["N", "Ń"],
        ["O", "Ó"],
        ["P", "Ṕ"],
        ["R", "Ŕ"],
        ["S", "Ś"],
        ["U", "Ú"],
        ["V", "V́"],
        ["W", "Ẃ"],
        ["Y", "Ý"],
        ["Z", "Ź"],
        ["a", "á"],
        ["c", "ć"],
        ["e", "é"],
        ["g", "ǵ"],
        ["i", "í"],
        ["j", "ȷ́"],
        ["k", "ḱ"],
        ["l", "ĺ"],
        ["m", "ḿ"],
        ["n", "ń"],
        ["o", "ó"],
        ["p", "ṕ"],
        ["r", "ŕ"],
        ["s", "ś"],
        ["u", "ú"],
        ["v", "v́"],
        ["w", "ẃ"],
        ["y", "ý"],
        ["z", "ź"],
        ["Ç", "Ḉ"],
        ["Ê", "Ế"],
        ["ç", "ḉ"],
        ["ê", "ế"],
    ]),
    addGrave: new Map([
        ["A", "À"],
        ["E", "È"],
        ["I", "Ì"],
        ["M", "M̀"],
        ["N", "Ǹ"],
        ["O", "Ò"],
        ["U", "Ù"],
        ["V", "V̀"],
        ["W", "Ẁ"],
        ["Y", "Ỳ"],
        ["a", "à"],
        ["e", "è"],
        ["i", "ì"],
        ["m", "m̀"],
        ["n", "ǹ"],
        ["o", "ò"],
        ["u", "ù"],
        ["v", "v̀"],
        ["w", "ẁ"],
        ["y", "ỳ"],
        ["Ê", "Ề"],
        ["ê", "ề"],
    ]),
    addCaron: new Map([
        ["0", "₀"],
        ["1", "₁"],
        ["2", "₂"],
        ["3", "₃"],
        ["4", "₄"],
        ["5", "₅"],
        ["6", "₆"],
        ["7", "₇"],
        ["8", "₈"],
        ["9", "₉"],
        ["A", "Ǎ"],
        ["C", "Č"],
        ["D", "Ď"],
        ["E", "Ě"],
        ["G", "Ǧ"],
        ["H", "Ȟ"],
        ["I", "Ǐ"],
        ["K", "Ǩ"],
        ["L", "Ľ"],
        ["N", "Ň"],
        ["O", "Ǒ"],
        ["R", "Ř"],
        ["S", "Š"],
        ["T", "Ť"],
        ["U", "Ǔ"],
        ["Z", "Ž"],
        ["a", "ǎ"],
        ["c", "č"],
        ["d", "ď"],
        ["e", "ě"],
        ["g", "ǧ"],
        ["h", "ȟ"],
        ["i", "ǐ"],
        ["j", "ǰ"],
        ["k", "ǩ"],
        ["l", "ľ"],
        ["n", "ň"],
        ["o", "ǒ"],
        ["r", "ř"],
        ["s", "š"],
        ["t", "ť"],
        ["u", "ǔ"],
        ["z", "ž"],
    ]),
    addBar: new Map([
        ["A", "Ⱥ"],
        ["B", "Ƀ"],
        ["C", "Ȼ"],
        ["D", "Đ"],
        ["E", "Ɇ"],
        ["G", "Ǥ"],
        ["H", "Ħ"],
        ["I", "Ɨ"],
        ["J", "Ɉ"],
        ["L", "Ł"],
        ["O", "Ø"],
        ["P", "Ᵽ"],
        ["R", "Ɍ"],
        ["T", "Ŧ"],
        ["U", "Ʉ"],
        ["Y", "Ɏ"],
        ["Z", "Ƶ"],
        ["a", "ⱥ"],
        ["b", "ƀ"],
        ["c", "ȼ"],
        ["d", "đ"],
        ["e", "ɇ"],
        ["g", "ǥ"],
        ["h", "ħ"],
        ["i", "ɨ"],
        ["j", "ɉ"],
        ["l", "ł"],
        ["o", "ø"],
        ["p", "ᵽ"],
        ["r", "ɍ"],
        ["t", "ŧ"],
        ["u", "ʉ"],
        ["y", "ɏ"],
        ["z", "ƶ"],
    ]),
    addBreve: new Map([
        ["A", "Ă"],
        ["E", "Ĕ"],
        ["G", "Ğ"],
        ["I", "Ĭ"],
        ["O", "Ŏ"],
        ["U", "Ŭ"],
        ["a", "ă"],
        ["e", "ĕ"],
        ["g", "ğ"],
        ["i", "ĭ"],
        ["o", "ŏ"],
        ["u", "ŭ"],
        ["À", "Ằ"],
        ["à", "ằ"],
    ]),
    addTilde: new Map([
        ["A", "Ã"],
        ["E", "Ẽ"],
        ["I", "Ĩ"],
        ["N", "Ñ"],
        ["O", "Õ"],
        ["U", "Ũ"],
        ["V", "Ṽ"],
        ["Y", "Ỹ"],
        ["a", "ã"],
        ["e", "ẽ"],
        ["i", "ĩ"],
        ["n", "ñ"],
        ["o", "õ"],
        ["u", "ũ"],
        ["v", "ṽ"],
        ["y", "ỹ"],
        ["Ê", "Ễ"],
        ["ê", "ễ"],
    ]),
    addMacron: new Map([
        ["A", "Ā"],
        ["E", "Ē"],
        ["G", "Ḡ"],
        ["I", "Ī"],
        ["O", "Ō"],
        ["U", "Ū"],
        ["Y", "Ȳ"],
        ["a", "ā"],
        ["e", "ē"],
        ["g", "ḡ"],
        ["i", "ī"],
        ["o", "ō"],
        ["u", "ū"],
        ["y", "ȳ"],
        ["È", "Ḕ"],
        ["É", "Ḗ"],
        ["è", "ḕ"],
        ["é", "ḗ"],
    ]),
    addCedilla: new Map([
        ["C", "Ç"],
        ["D", "Ḑ"],
        ["E", "Ȩ"],
        ["G", "Ģ"],
        ["H", "Ḩ"],
        ["K", "Ķ"],
        ["L", "Ļ"],
        ["N", "Ņ"],
        ["R", "Ŗ"],
        ["S", "Ş"],
        ["T", "Ţ"],
        ["c", "ç"],
        ["d", "ḑ"],
        ["e", "ȩ"],
        ["g", "ģ"],
        ["h", "ḩ"],
        ["k", "ķ"],
        ["l", "ļ"],
        ["n", "ņ"],
        ["r", "ŗ"],
        ["s", "ş"],
        ["t", "ţ"],
    ]),
    addOverring: new Map([
        ["A", "Å"],
        ["U", "Ů"],
        ["a", "å"],
        ["u", "ů"],
        ["w", "ẘ"],
        ["y", "ẙ"],
    ]),
    toGreek: new Map([
        ["A", "α"],
        ["D", "Δ"],
        ["F", "Φ"],
        ["G", "Γ"],
        ["J", "Θ"],
        ["L", "Λ"],
        ["P", "Π"],
        ["Q", "Χ"],
        ["R", "Ρ"],
        ["S", "Σ"],
        ["U", "Υ"],
        ["W", "Ω"],
        ["X", "Ξ"],
        ["Y", "Ψ"],
        ["b", "β"],
        ["d", "δ"],
        ["e", "ε"],
        ["f", "φ"],
        ["g", "γ"],
        ["h", "η"],
        ["i", "ι"],
        ["j", "θ"],
        ["k", "κ"],
        ["l", "λ"],
        ["m", "μ"],
        ["n", "ν"],
        ["p", "π"],
        ["q", "χ"],
        ["r", "ρ"],
        ["s", "σ"],
        ["t", "τ"],
        ["u", "υ"],
        ["w", "ω"],
        ["x", "ξ"],
        ["y", "ψ"],
        ["z", "ζ"],
    ]),
    addIotasub: new Map([
        ["A", "Ą"],
        ["E", "Ę"],
        ["I", "Į"],
        ["O", "Ǫ"],
        ["U", "Ų"],
        ["a", "ą"],
        ["e", "ę"],
        ["i", "į"],
        ["o", "ǫ"],
        ["u", "ų"],
    ]),
};

export class Keyboard {
    // Async factory: the layout JSON comes from main via the bridge
    // (edex.assets.getKeyboardLayout); the constructor only ever sees
    // the parsed object, never a file path.
    static async create(opts: { layout: string; container: string }): Promise<Keyboard> {
        if (!opts.layout || !opts.container) throw new Error("Missing options");
        const layout = await window.edex.assets.getKeyboardLayout(opts.layout);
        return new Keyboard({ ...opts, layout });
    }

    declare ctrlseq: string[];
    declare container: HTMLElement;
    declare linkedToTerm: boolean;
    declare detach: () => void;
    declare attach: () => void;
    declare _shortcuts: Record<string, Shortcut[]>;
    declare keydownHandler: (e: KeyboardEvent) => void;

    constructor(opts: { layout: KeyboardLayout; container: string }) {
        if (!opts.layout || !opts.container) throw new Error("Missing options");

        const layout = opts.layout;
        this.ctrlseq = ["", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""];
        this.container = document.getElementById(opts.container) as HTMLElement;

        this.linkedToTerm = true;
        this.detach = () => {
            this.linkedToTerm = false;
        };
        this.attach = () => {
            this.linkedToTerm = true;
        };

        // Set default keyboard properties
        this.container.dataset.isShiftOn = false as unknown as string;
        this.container.dataset.isCapsLckOn = false as unknown as string;
        this.container.dataset.isAltOn = false as unknown as string;
        this.container.dataset.isCtrlOn = false as unknown as string;
        this.container.dataset.isFnOn = false as unknown as string;

        this.container.dataset.passwordMode = false as unknown as string;

        // Build arrays for enabling keyboard shortcuts
        this._shortcuts = {
            CtrlAltShift: [],
            CtrlAlt: [],
            CtrlShift: [],
            AltShift: [],
            Ctrl: [],
            Alt: [],
            Shift: [],
        };
        window.shortcuts.forEach((scut: Shortcut) => {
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
                    this._shortcuts[cat]!.push(ncut);
                }
            } else {
                this._shortcuts[cat]!.push(cut);
            }
        });

        // Parse keymap and create DOM
        Object.keys(layout).forEach((row) => {
            const rowElement = document.createElement("div");
            rowElement.className = "keyboard_row";
            rowElement.id = row;
            this.container.appendChild(rowElement);
            layout[row]!.forEach((keyObj) => {
                const key = document.createElement("div");
                key.setAttribute("class", "keyboard_key");

                if (keyObj.cmd === " ") {
                    key.setAttribute("id", "keyboard_spacebar");
                } else if (keyObj.cmd === "\r") {
                    key.setAttribute("class", "keyboard_key keyboard_enter");
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    key.innerHTML = `<h1>${window._escapeHtml(keyObj.name)}</h1>`;
                } else {
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    key.innerHTML = `
                        <h5>${window._escapeHtml(keyObj.altshift_name || "")}</h5>
                        <h4>${window._escapeHtml(keyObj.fn_name || "")}</h4>
                        <h3>${window._escapeHtml(keyObj.alt_name || "")}</h3>
                        <h2>${window._escapeHtml(keyObj.shift_name || "")}</h2>
                        <h1>${window._escapeHtml(keyObj.name || "")}</h1>`;
                }

                // Icon support, overrides previously defined innerHTML
                // Arrow and other icons
                let icon: string;
                if ((keyObj.name as string).startsWith("ESCAPED|-- ICON: ")) {
                    keyObj.name = (keyObj.name as string).slice(17);
                    switch (keyObj.name) {
                        case "ARROW_UP":
                            icon = `<svg viewBox="0 0 24.00 24.00"><path fill-opacity="1" d="m12.00004 7.99999 4.99996 5h-2.99996v4.00001h-4v-4.00001h-3z"/><path stroke-linejoin="round" fill-opacity="0.65" d="m4 3h16c1.1046 0 1-0.10457 1 1v16c0 1.1046 0.1046 1-1 1h-16c-1.10457 0-1 0.1046-1-1v-16c0-1.10457-0.10457-1 1-1zm0 1v16h16v-16z"/></svg>`;
                            break;
                        case "ARROW_LEFT":
                            icon = `<svg viewBox="0 0 24.00 24.00"><path fill-opacity="1" d="m7.500015 12.499975 5-4.99996v2.99996h4.00001v4h-4.00001v3z"/><path stroke-linejoin="round" fill-opacity="0.65" d="m4 3h16c1.1046 0 1-0.10457 1 1v16c0 1.1046 0.1046 1-1 1h-16c-1.10457 0-1 0.1046-1-1v-16c0-1.10457-0.10457-1 1-1zm0 1v16h16v-16z"/></svg>`;
                            break;
                        case "ARROW_DOWN":
                            icon = `<svg viewBox="0 0 24.00 24.00"><path fill-opacity="1" d="m12 17-4.99996-5h2.99996v-4.00001h4v4.00001h3z"/><path stroke-linejoin="round" fill-opacity="0.65" d="m4 3h16c1.1046 0 1-0.10457 1 1v16c0 1.1046 0.1046 1-1 1h-16c-1.10457 0-1 0.1046-1-1v-16c0-1.10457-0.10457-1 1-1zm0 1v16h16v-16z"/></svg>`;
                            break;
                        case "ARROW_RIGHT":
                            icon = `<svg viewBox="0 0 24.00 24.00"><path fill-opacity="1" d="m16.500025 12.500015-5 4.99996v-2.99996h-4.00001v-4h4.00001v-3z"/><path stroke-linejoin="round" fill-opacity="0.65" d="m4 3h16c1.1046 0 1-0.10457 1 1v16c0 1.1046 0.1046 1-1 1h-16c-1.10457 0-1 0.1046-1-1v-16c0-1.10457-0.10457-1 1-1zm0 1v16h16v-16z"/></svg>`;
                            break;
                        default:
                            icon = `<svg viewBox="0 0 24.00 24.00"><path fill="#ff0000" fill-opacity="1" d="M 8.27125,2.9978L 2.9975,8.27125L 2.9975,15.7275L 8.27125,21.0012L 15.7275,21.0012C 17.485,19.2437 21.0013,15.7275 21.0013,15.7275L 21.0013,8.27125L 15.7275,2.9978M 9.10125,5L 14.9025,5L 18.9988,9.10125L 18.9988,14.9025L 14.9025,18.9988L 9.10125,18.9988L 5,14.9025L 5,9.10125M 9.11625,7.705L 7.705,9.11625L 10.5912,12.0025L 7.705,14.8825L 9.11625,16.2937L 12.0025,13.4088L 14.8825,16.2937L 16.2938,14.8825L 13.4087,12.0025L 16.2938,9.11625L 14.8825,7.705L 12.0025,10.5913"/></svg>`;
                    }

                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    key.innerHTML = icon;
                }

                Object.keys(keyObj).forEach((property) => {
                    for (let i = 1; i < this.ctrlseq.length; i++) {
                        keyObj[property] = keyObj[property]!.replace(
                            "~~~CTRLSEQ" + i + "~~~",
                            this.ctrlseq[i] as string
                        );
                    }
                    if (property.endsWith("cmd")) {
                        key.dataset[property] = keyObj[property];
                    }
                });

                (document.getElementById(row) as HTMLElement).appendChild(key);
            });
        });

        (this.container.childNodes as unknown as HTMLElement[]).forEach((row) => {
            (row.childNodes as unknown as KeyElement[]).forEach((key) => {
                const enterElements = document.querySelectorAll(".keyboard_enter");

                if ((key.attributes as unknown as Record<string, Attr>)["class"]!.value.endsWith("keyboard_enter")) {
                    // The enter key is divided in two dom elements, so we bind their animations here

                    key.onmousedown = (e) => {
                        this.pressKey(key);
                        key.holdTimeout = setTimeout(() => {
                            key.holdInterval = setInterval(() => {
                                this.pressKey(key);
                            }, 70);
                        }, 400);

                        enterElements.forEach((key) => {
                            key.setAttribute("class", "keyboard_key active keyboard_enter");
                        });

                        // Keep focus on the terminal
                        if (window.keyboard.linkedToTerm) window.term[window.currentTerm]!.term.focus();
                        if (this.container.dataset.passwordMode === "false") window.audioManager.granted.play();
                        e.preventDefault();
                    };
                    key.onmouseup = () => {
                        clearTimeout(key.holdTimeout);
                        clearInterval(key.holdInterval);

                        enterElements.forEach((key) => {
                            key.setAttribute("class", "keyboard_key blink keyboard_enter");
                        });
                        setTimeout(() => {
                            enterElements.forEach((key) => {
                                key.setAttribute("class", "keyboard_key keyboard_enter");
                            });
                        }, 100);
                    };
                } else {
                    key.onmousedown = (e) => {
                        if (/^ESCAPED\|-- (CTRL|SHIFT|ALT){1}.*/.test(key.dataset.cmd as string)) {
                            const cmd = (key.dataset.cmd as string).slice(11);
                            if (cmd.startsWith("CTRL")) {
                                this.container.dataset.isCtrlOn = "true";
                            }
                            if (cmd.startsWith("SHIFT")) {
                                this.container.dataset.isShiftOn = "true";
                            }
                            if (cmd.startsWith("ALT")) {
                                this.container.dataset.isAltOn = "true";
                            }
                        } else {
                            key.holdTimeout = setTimeout(() => {
                                key.holdInterval = setInterval(() => {
                                    this.pressKey(key);
                                }, 70);
                            }, 400);
                            this.pressKey(key);
                        }

                        // Keep focus on the terminal
                        if (window.keyboard.linkedToTerm) window.term[window.currentTerm]!.term.focus();
                        if (this.container.dataset.passwordMode === "false") window.audioManager.stdin.play();
                        e.preventDefault();
                    };
                    key.onmouseup = () => {
                        if (/^ESCAPED\|-- (CTRL|SHIFT|ALT){1}.*/.test(key.dataset.cmd as string)) {
                            const cmd = (key.dataset.cmd as string).slice(11);
                            if (cmd.startsWith("CTRL")) {
                                this.container.dataset.isCtrlOn = "false";
                            }
                            if (cmd.startsWith("SHIFT")) {
                                this.container.dataset.isShiftOn = "false";
                            }
                            if (cmd.startsWith("ALT")) {
                                this.container.dataset.isAltOn = "false";
                            }
                        } else {
                            clearTimeout(key.holdTimeout);
                            clearInterval(key.holdInterval);
                        }

                        key.setAttribute("class", "keyboard_key blink");
                        setTimeout(() => {
                            key.setAttribute("class", "keyboard_key");
                        }, 100);
                    };
                }

                // See #229
                key.onmouseleave = () => {
                    clearTimeout(key.holdTimeout);
                    clearInterval(key.holdInterval);
                };
            });
        });

        // Tactile multi-touch support (#100)
        this.container.addEventListener("touchstart", (e) => {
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
        });
        const dropKeyTouchHandler = (e: TouchEvent) => {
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
        };
        this.container.addEventListener("touchend", dropKeyTouchHandler);
        this.container.addEventListener("touchcancel", dropKeyTouchHandler);

        // Bind actual keyboard actions to on-screen animations (for use without a touchscreen)
        const findKey = (e: KeyboardEvent) => {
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
            if (key === null && e.code === "Escape") key = document.querySelector('div.keyboard_key[data-cmd=""]');
            if (key === null && e.code === "Backspace") key = document.querySelector('div.keyboard_key[data-cmd=""]');
            if (key === null && e.code === "ArrowUp") key = document.querySelector('div.keyboard_key[data-cmd="OA"]');
            if (key === null && e.code === "ArrowLeft") key = document.querySelector('div.keyboard_key[data-cmd="OD"]');
            if (key === null && e.code === "ArrowDown") key = document.querySelector('div.keyboard_key[data-cmd="OB"]');
            if (key === null && e.code === "ArrowRight")
                key = document.querySelector('div.keyboard_key[data-cmd="OC"]');
            if (key === null && e.code === "Enter") key = document.querySelectorAll("div.keyboard_key.keyboard_enter");

            // Find "rare" keys (ctrl and alt symbols)
            if (key === null) key = document.querySelector('div.keyboard_key[data-ctrl_cmd="' + e.key + '"]');
            if (key === null) key = document.querySelector('div.keyboard_key[data-alt_cmd="' + e.key + '"]');

            return key;
        };

        this.keydownHandler = (e: KeyboardEvent) => {
            // See #330
            if (e.getModifierState("AltGraph") && e.code === "AltRight") {
                document
                    .querySelector('div.keyboard_key[data-cmd="ESCAPED|-- CTRL: LEFT"]')!
                    .setAttribute("class", "keyboard_key");
            }

            // See #440
            if (e.code === "ControlLeft" || e.code === "ControlRight")
                this.container.dataset.isCtrlOn = true as unknown as string;
            if (e.code === "ShiftLeft" || e.code === "ShiftRight")
                this.container.dataset.isShiftOn = true as unknown as string;
            if (e.code === "AltLeft" || e.code === "AltRight")
                this.container.dataset.isAltOn = true as unknown as string;
            if (e.code === "CapsLock" && this.container.dataset.isCapsLckOn !== "true")
                this.container.dataset.isCapsLckOn = true as unknown as string;
            if (e.code === "CapsLock" && this.container.dataset.isCapsLckOn === "true")
                this.container.dataset.isCapsLckOn = false as unknown as string;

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
                if (this.container.dataset.passwordMode === "false") window.audioManager.stdin.play();
            }
        };

        document.onkeydown = this.keydownHandler;

        document.onkeyup = (e: KeyboardEvent) => {
            // See #330
            if (e.key === "Control" && e.getModifierState("AltGraph")) return;

            // See #440
            if (e.code === "ControlLeft" || e.code === "ControlRight")
                this.container.dataset.isCtrlOn = false as unknown as string;
            if (e.code === "ShiftLeft" || e.code === "ShiftRight")
                this.container.dataset.isShiftOn = false as unknown as string;
            if (e.code === "AltLeft" || e.code === "AltRight")
                this.container.dataset.isAltOn = false as unknown as string;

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

            if (this.container.dataset.passwordMode === "false" && e.key === "Enter")
                window.audioManager.granted.play();
        };

        window.addEventListener("blur", () => {
            document.querySelectorAll("div.keyboard_key.active").forEach((key) => {
                key.setAttribute("class", (key.getAttribute("class") as string).replace("active", ""));
                (key as KeyElement).onmouseup!({
                    preventDefault: () => {
                        return true;
                    },
                });
            });
        });
    }
    pressKey(key: KeyElement): boolean | undefined {
        let cmd = key.dataset.cmd || "";

        // Keyboard shortcuts
        let shortcutsCat = "";
        if (this.container.dataset.isCtrlOn === "true") shortcutsCat += "Ctrl";
        if (this.container.dataset.isAltOn === "true") shortcutsCat += "Alt";
        if (this.container.dataset.isShiftOn === "true") shortcutsCat += "Shift";

        let shortcutsTriggered = false;

        if (shortcutsCat.length > 1) {
            this._shortcuts[shortcutsCat]!.forEach((cut) => {
                if (!cut.enabled) return;

                const trig = cut.trigger
                    .toLowerCase()
                    .replace("plus", "+")
                    .replace("space", " ")
                    .replace("tab", "\t")
                    .replace(/backspace|delete/, "\b")
                    .replace(/esc|escape/, this.ctrlseq[1] as string)
                    .replace(/return|enter/, "\r");

                if (cmd !== trig) return;

                if (cut.type === "app") {
                    window.useAppShortcut(cut.action);
                    shortcutsTriggered = true;
                } else if (cut.type === "shell") {
                    const fn = cut.linebreak ? "writelr" : "write";
                    window.term[window.currentTerm]![fn](cut.action);
                } else {
                    console.warn(`${cut.trigger} has unknown type`);
                }
            });
        }

        if (shortcutsTriggered) return;

        // Modifiers
        if (
            (this.container.dataset.isShiftOn === "true" && key.dataset.shift_cmd) ||
            (this.container.dataset.isCapsLckOn === "true" && key.dataset.shift_cmd)
        )
            cmd = key.dataset.shift_cmd as string;
        if (this.container.dataset.isCapsLckOn === "true" && key.dataset.capslck_cmd)
            cmd = key.dataset.capslck_cmd as string;
        if (this.container.dataset.isCtrlOn === "true" && key.dataset.ctrl_cmd) cmd = key.dataset.ctrl_cmd as string;
        if (this.container.dataset.isAltOn === "true" && key.dataset.alt_cmd) cmd = key.dataset.alt_cmd as string;
        if (
            this.container.dataset.isAltOn === "true" &&
            this.container.dataset.isShiftOn === "true" &&
            key.dataset.altshift_cmd
        )
            cmd = key.dataset.altshift_cmd as string;
        if (this.container.dataset.isFnOn === "true" && key.dataset.fn_cmd) cmd = key.dataset.fn_cmd as string;
        if (this.container.dataset.isNextCircum === "true") {
            cmd = this.addCircum(cmd);
            this.container.dataset.isNextCircum = "false";
        }
        if (this.container.dataset.isNextTrema === "true") {
            cmd = this.addTrema(cmd);
            this.container.dataset.isNextTrema = "false";
        }
        if (this.container.dataset.isNextAcute === "true") {
            cmd = this.addAcute(cmd);
            this.container.dataset.isNextAcute = "false";
        }
        if (this.container.dataset.isNextGrave === "true") {
            cmd = this.addGrave(cmd);
            this.container.dataset.isNextGrave = "false";
        }
        if (this.container.dataset.isNextCaron === "true") {
            cmd = this.addCaron(cmd);
            this.container.dataset.isNextCaron = "false";
        }
        if (this.container.dataset.isNextBar === "true") {
            cmd = this.addBar(cmd);
            this.container.dataset.isNextBar = "false";
        }
        if (this.container.dataset.isNextBreve === "true") {
            cmd = this.addBreve(cmd);
            this.container.dataset.isNextBreve = "false";
        }
        if (this.container.dataset.isNextTilde === "true") {
            cmd = this.addTilde(cmd);
            this.container.dataset.isNextTilde = "false";
        }
        if (this.container.dataset.isNextMacron === "true") {
            cmd = this.addMacron(cmd);
            this.container.dataset.isNextMacron = "false";
        }
        if (this.container.dataset.isNextCedilla === "true") {
            cmd = this.addCedilla(cmd);
            this.container.dataset.isNextCedilla = "true";
        }
        if (this.container.dataset.isNextOverring === "true") {
            cmd = this.addOverring(cmd);
            this.container.dataset.isNextOverring = "false";
        }
        if (this.container.dataset.isNextGreek === "true") {
            cmd = this.toGreek(cmd);
            this.container.dataset.isNextGreek = "false";
        }
        if (this.container.dataset.isNextIotasub === "true") {
            cmd = this.addIotasub(cmd);
            this.container.dataset.isNextIotasub = "false";
        }

        // Escaped commands
        if (cmd.startsWith("ESCAPED|-- ")) {
            cmd = cmd.slice(11);
            switch (cmd) {
                case "CAPSLCK: ON":
                    this.container.dataset.isCapsLckOn = "true";
                    return true;
                case "CAPSLCK: OFF":
                    this.container.dataset.isCapsLckOn = "false";
                    return true;
                case "FN: ON":
                    this.container.dataset.isFnOn = "true";
                    return true;
                case "FN: OFF":
                    this.container.dataset.isFnOn = "false";
                    return true;
                case "CIRCUM":
                    this.container.dataset.isNextCircum = "true";
                    return true;
                case "TREMA":
                    this.container.dataset.isNextTrema = "true";
                    return true;
                case "ACUTE":
                    this.container.dataset.isNextAcute = "true";
                    return true;
                case "GRAVE":
                    this.container.dataset.isNextGrave = "true";
                    return true;
                case "CARON":
                    this.container.dataset.isNextCaron = "true";
                    return true;
                case "BAR":
                    this.container.dataset.isNextBar = "true";
                    return true;
                case "BREVE":
                    this.container.dataset.isNextBreve = "true";
                    return true;
                case "TILDE":
                    this.container.dataset.isNextTilde = "true";
                    return true;
                case "MACRON":
                    this.container.dataset.isNextMacron = "true";
                    return true;
                case "CEDILLA":
                    this.container.dataset.isNextCedilla = "true";
                    return true;
                case "OVERRING":
                    this.container.dataset.isNextOverring = "true";
                    return true;
                case "GREEK":
                    this.container.dataset.isNextGreek = "true";
                    return true;
                case "IOTASUB":
                    this.container.dataset.isNextIotasub = "true";
                    return true;
            }
        }

        if (cmd === "\n") {
            if (window.keyboard.linkedToTerm) {
                window.term[window.currentTerm]!.writelr("");
            } else {
                (document.activeElement as HTMLElement).dispatchEvent(new CustomEvent("change", { detail: "enter" }));
            }
            return true;
        }

        if (window.keyboard.linkedToTerm) {
            window.term[window.currentTerm]!.write(cmd);
        } else {
            let isDelete = false;
            const activeElement = document.activeElement as HTMLInputElement;
            if (typeof activeElement.value !== "undefined") {
                switch (cmd) {
                    case "":
                        activeElement.value = activeElement.value.slice(0, -1);
                        isDelete = true;
                        break;
                    case "OD":
                        activeElement.selectionStart = (activeElement.selectionStart as number) - 1;
                        activeElement.selectionEnd = activeElement.selectionStart;
                        break;
                    case "OC":
                        activeElement.selectionEnd = (activeElement.selectionEnd as number) + 1;
                        activeElement.selectionStart = activeElement.selectionEnd;
                        break;
                    default:
                        if (this.ctrlseq.indexOf(cmd.slice(0, 1)) !== -1) {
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
    togglePasswordMode(): string {
        let d = this.container.dataset.passwordMode as string;
        d === "true" ? (d = "false") : (d = "true");
        this.container.dataset.passwordMode = d;
        // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
        window.passwordMode = d;
        return d;
    }
    addCircum(char: string): string {
        const table = DIACRITIC_TABLES.addCircum;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    addTrema(char: string): string {
        const table = DIACRITIC_TABLES.addTrema;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    addAcute(char: string): string {
        const table = DIACRITIC_TABLES.addAcute;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    addGrave(char: string): string {
        const table = DIACRITIC_TABLES.addGrave;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    addCaron(char: string): string {
        const table = DIACRITIC_TABLES.addCaron;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    addBar(char: string): string {
        const table = DIACRITIC_TABLES.addBar;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    addBreve(char: string): string {
        const table = DIACRITIC_TABLES.addBreve;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    addTilde(char: string): string {
        const table = DIACRITIC_TABLES.addTilde;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    addMacron(char: string): string {
        const table = DIACRITIC_TABLES.addMacron;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    addCedilla(char: string): string {
        const table = DIACRITIC_TABLES.addCedilla;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    addOverring(char: string): string {
        const table = DIACRITIC_TABLES.addOverring;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    toGreek(char: string): string {
        const table = DIACRITIC_TABLES.toGreek;
        return table.has(char) ? (table.get(char) as string) : char;
    }
    addIotasub(char: string): string {
        const table = DIACRITIC_TABLES.addIotasub;
        return table.has(char) ? (table.get(char) as string) : char;
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `Keyboard` global until they
// import this module; publishing on window keeps that working
// unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.Keyboard = Keyboard;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        Keyboard,
    };
}
