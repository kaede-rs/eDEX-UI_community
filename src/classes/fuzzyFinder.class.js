class FuzzyFinder {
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
                delete window.activeFuzzyFinder;
                window.keyboard.attach();
                window.term[window.currentTerm].term.focus();
            }
        );

        this.input = /** @type {any} */ (document.getElementById("fuzzyFinder"));
        this.results = /** @type {any} */ (document.getElementById("fuzzyFinder-results"));

        // One delegated click listener for the result items (replaces
        // the inline onclick on each <li>); it survives search()
        // re-rendering the list.
        this.results.addEventListener("click", (e) => {
            const li = /** @type {any} */ (e.target).closest("li[id^='fuzzyFinderMatch-']");
            if (!li) return;
            document.querySelector("li.fuzzyFinderMatchSelected")?.removeAttribute("class");
            li.setAttribute("class", "fuzzyFinderMatchSelected");
        });

        this.input.addEventListener("input", (e) => {
            if ((e.inputType && e.inputType.startsWith("delete")) || (e.detail && e.detail.startsWith("delete"))) {
                this.input.value = "";
                this.search("");
            } else {
                this.search(this.input.value);
            }
        });
        this.input.addEventListener("change", (e) => {
            if (e.detail === "enter") {
                this.submit();
            }
        });
        this.input.addEventListener("keydown", (e) => {
            let selectedEl, selected, next, nextEl;
            switch (e.key) {
                case "Enter":
                    this.submit();
                    e.preventDefault();
                    break;
                case "ArrowDown":
                    selectedEl = /** @type {any} */ (document.querySelector("li.fuzzyFinderMatchSelected"));
                    selected = Number(selectedEl.id.slice(17));
                    next = document.getElementById(`fuzzyFinderMatch-${selected + 1}`) ? selected + 1 : 0;
                    nextEl = /** @type {any} */ (document.getElementById(`fuzzyFinderMatch-${next}`));
                    selectedEl.removeAttribute("class");
                    nextEl.setAttribute("class", "fuzzyFinderMatchSelected");
                    e.preventDefault();
                    break;
                case "ArrowUp":
                    selectedEl = /** @type {any} */ (document.querySelector("li.fuzzyFinderMatchSelected"));
                    selected = Number(selectedEl.id.slice(17));
                    next = document.getElementById(`fuzzyFinderMatch-${selected - 1}`) ? selected - 1 : 0;
                    nextEl = /** @type {any} */ (document.getElementById(`fuzzyFinderMatch-${next}`));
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

    search(text) {
        const files = window.fsDisp.cwd;
        let i = 0;
        const results = files.filter((file) => {
            if (i >= 5 || file.type === "showDisks" || file.type === "up") {
                return;
            } else if (file.name.toLowerCase().includes(text.toLowerCase())) {
                i++;
                return true;
            }
        });

        results.sort((a, b) => {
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
        results.forEach((file, i) => {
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
    async submit() {
        const file = /** @type {any} */ (document.querySelector("li.fuzzyFinderMatchSelected")).innerText;
        if (file === "No results" || file.length <= 0) {
            this.disp.close();
            return;
        }

        const filePath = await window.edex.fs.resolvePath(window.fsDisp.dirpath, file);

        try {
            window.term[window.currentTerm].write(
                window.shellQuote(filePath, window.edexAppInfo.platform, window.settings.shell)
            );
        } catch (err) {
            // Control-char filename: refuse to type it (Phase 12a).
            console.warn(err);
        }
        this.disp.close();
    }
}

// Guarded: after the bridge flip the renderer has no `module` global
// (sandboxed); the class is loaded via <script> and used as bare
// `FuzzyFinder`.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        FuzzyFinder,
    };
}
