declare global {
    interface Window {
        FuzzyFinder: typeof FuzzyFinder;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

type CwdFile = { name: string; type: string };

export class FuzzyFinder {
    declare disp: { close: () => void };
    declare input: HTMLInputElement;
    declare results: HTMLElement;

    constructor() {
        if (document.getElementById("fuzzyFinder") || document.getElementById("settingsEditor")) {
            return;
        }

        window.keyboard.detach();

        this.disp = new Modal(
            {
                type: "custom",
                title: "Fuzzy cwd file search",
                html: `<input type="search" id="fuzzyFinder" placeholder="Search file in cwd..." />
                <ul id="fuzzyFinder-results">
                    <li class="fuzzyFinderMatchSelected"></li>
                    <li></li>
                    <li></li>
                    <li></li>
                    <li></li>
                </ul>`,
                buttons: [{ label: "Select", action: () => window.activeFuzzyFinder.submit() }],
            },
            () => {
                delete (window as Partial<Window>).activeFuzzyFinder;
                window.keyboard.attach();
                window.term[window.currentTerm]!.term.focus();
            }
        );

        this.input = document.getElementById("fuzzyFinder") as HTMLInputElement;
        this.results = document.getElementById("fuzzyFinder-results") as HTMLElement;

        // One delegated click listener for the result items (replaces
        // the inline onclick on each <li>); it survives search()
        // re-rendering the list.
        this.results.addEventListener("click", (e) => {
            const li = (e.target as HTMLElement).closest("li[id^='fuzzyFinderMatch-']");
            if (!li) return;
            document.querySelector("li.fuzzyFinderMatchSelected")?.removeAttribute("class");
            li.setAttribute("class", "fuzzyFinderMatchSelected");
        });

        this.input.addEventListener("input", (e) => {
            const ev = e as unknown as { inputType?: string; detail?: string };
            if ((ev.inputType && ev.inputType.startsWith("delete")) || (ev.detail && ev.detail.startsWith("delete"))) {
                this.input.value = "";
                this.search("");
            } else {
                this.search(this.input.value);
            }
        });
        this.input.addEventListener("change", (e) => {
            if ((e as Event & { detail?: string }).detail === "enter") {
                this.submit();
            }
        });
        this.input.addEventListener("keydown", (e) => {
            let selectedEl: HTMLElement, selected: number, next: number, nextEl: HTMLElement;
            switch (e.key) {
                case "Enter":
                    this.submit();
                    e.preventDefault();
                    break;
                case "ArrowDown":
                    selectedEl = document.querySelector("li.fuzzyFinderMatchSelected") as HTMLElement;
                    selected = Number(selectedEl.id.slice(17));
                    next = document.getElementById(`fuzzyFinderMatch-${selected + 1}`) ? selected + 1 : 0;
                    nextEl = document.getElementById(`fuzzyFinderMatch-${next}`) as HTMLElement;
                    selectedEl.removeAttribute("class");
                    nextEl.setAttribute("class", "fuzzyFinderMatchSelected");
                    e.preventDefault();
                    break;
                case "ArrowUp":
                    selectedEl = document.querySelector("li.fuzzyFinderMatchSelected") as HTMLElement;
                    selected = Number(selectedEl.id.slice(17));
                    next = document.getElementById(`fuzzyFinderMatch-${selected - 1}`) ? selected - 1 : 0;
                    nextEl = document.getElementById(`fuzzyFinderMatch-${next}`) as HTMLElement;
                    selectedEl.removeAttribute("class");
                    nextEl.setAttribute("class", "fuzzyFinderMatchSelected");
                    e.preventDefault();
                    break;
                default:
                // Do nothing, input event will be triggered
            }
        });

        this.search("");
        this.input.focus();
    }

    search(text: string): void {
        const files = window.fsDisp.cwd;
        let i = 0;
        const results = files.filter((file: CwdFile) => {
            if (i >= 5 || file.type === "showDisks" || file.type === "up") {
                return;
            } else if (file.name.toLowerCase().includes(text.toLowerCase())) {
                i++;
                return true;
            }
        });

        results.sort((a: CwdFile, b: CwdFile) => {
            if (
                a.name.toLowerCase().startsWith(text.toLowerCase()) &&
                !b.name.toLowerCase().startsWith(text.toLowerCase())
            ) {
                return -1;
            } else if (
                !a.name.toLowerCase().startsWith(text.toLowerCase()) &&
                b.name.toLowerCase().startsWith(text.toLowerCase())
            ) {
                return 1;
            } else {
                return 0;
            }
        });

        this.results.textContent = "";
        if (results.length === 0) {
            const li = document.createElement("li");
            li.className = "fuzzyFinderMatchSelected";
            li.textContent = "No results";
            this.results.appendChild(li);
        }
        results.forEach((file: CwdFile, i: number) => {
            const li = document.createElement("li");
            li.id = `fuzzyFinderMatch-${i}`;
            if (i === 0) li.className = "fuzzyFinderMatchSelected";
            li.textContent = file.name;
            this.results.appendChild(li);
        });
        for (let i = Math.max(results.length, 1); i < 5; i++) {
            this.results.appendChild(document.createElement("li"));
        }
    }
    async submit(): Promise<void> {
        const file = (document.querySelector("li.fuzzyFinderMatchSelected") as HTMLElement).innerText;
        if (file === "No results" || file.length <= 0) {
            this.disp.close();
            return;
        }

        const filePath = await window.edex.fs.resolvePath(window.fsDisp.dirpath, file);

        try {
            window.term[window.currentTerm]!.write(
                window.shellQuote(filePath, window.edexAppInfo.platform, window.settings.shell)
            );
        } catch (err) {
            // Control-char filename: refuse to type it.
            console.warn(err);
        }
        this.disp.close();
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `FuzzyFinder` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.FuzzyFinder = FuzzyFinder;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        FuzzyFinder,
    };
}
