<script module lang="ts">
    import type { ModalHandle } from "./Modal.svelte";

    // Imperative instance shape, identical to the old FuzzyFinder
    // class instance (window.activeFuzzyFinder holds this object).
    export type FuzzyFinderHandle = {
        disp: ModalHandle;
        input: HTMLInputElement;
        results: HTMLElement;
        search: (text: string) => void;
        submit: () => Promise<void>;
    };
</script>

<script lang="ts">
    import Modal from "./Modal.svelte";
    import { quoteShellArg } from "../../lib/shellQuote.js";
    // ModalHandle type comes from the module script import above.

    // Svelte port of classes/fuzzyFinder.class.ts. The modal content
    // markup is identical to the old html template (input#fuzzyFinder
    // + ul#fuzzyFinder-results with five li rows); results render
    // reactively into the same li structure. No <style>:
    // mod_fuzzyFinder.css stays global and untouched.
    // Props are read once at creation, as in the class constructor.
    let props: { handle: FuzzyFinderHandle } = $props();
    // svelte-ignore state_referenced_locally -- handle/props settled at mount, never reassigned
    const { handle } = props;

    type CwdFile = { name: string; type: string };
    type ResultRow = { id?: string; label: string; selected: boolean };

    // Renderer globals produced elsewhere (see _renderer.ts);
    // structural local view, resolved at call time as before.
    const w = window as unknown as {
        keyboard: { detach: () => void; attach: () => void };
        activeFuzzyFinder: FuzzyFinderHandle;
        term: Record<number, { term: { focus: () => void }; write: (cmd: string) => void } | null | undefined>;
        currentTerm: number;
        fsDisp: { cwd: CwdFile[]; dirpath: string };
        edex: { fs: { resolvePath: (base: string, file: string) => Promise<string> } };
        edexAppInfo: { platform: string };
        settings: { shell: string };
    };

    const blocked = Boolean(document.getElementById("fuzzyFinder") || document.getElementById("settingsEditor"));

    const disp = {} as ModalHandle;
    // Placeholder rows, replaced by search("") at setup — the same
    // five li the old html template shipped.
    let rows = $state<ResultRow[]>([
        { label: "", selected: true },
        { label: "", selected: false },
        { label: "", selected: false },
        { label: "", selected: false },
        { label: "", selected: false },
    ]);
    let input: HTMLInputElement;

    function search(text: string): void {
        const files = w.fsDisp.cwd;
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

        const next: ResultRow[] = [];
        if (results.length === 0) {
            next.push({ label: "No results", selected: true });
        }
        results.forEach((file: CwdFile, index: number) => {
            next.push({ id: `fuzzyFinderMatch-${index}`, label: file.name, selected: index === 0 });
        });
        for (let index = Math.max(results.length, 1); index < 5; index++) {
            next.push({ label: "", selected: false });
        }
        rows = next;
    }

    async function submit(): Promise<void> {
        const file = (document.querySelector("li.fuzzyFinderMatchSelected") as HTMLElement).innerText;
        if (file === "No results" || file.length <= 0) {
            disp.close();
            return;
        }

        const filePath = await w.edex.fs.resolvePath(w.fsDisp.dirpath, file);

        try {
            w.term[w.currentTerm]!.write(quoteShellArg(filePath, w.edexAppInfo.platform, w.settings.shell));
        } catch (err) {
            // Control-char filename: refuse to type it.
            console.warn(err);
        }
        disp.close();
    }

    function selectRow(id: string): void {
        rows = rows.map((row) => ({ ...row, selected: row.id === id }));
    }

    // One delegated click listener for the result items; it survives
    // search() re-rendering the list.
    function onResultsClick(e: MouseEvent): void {
        const li = (e.target as HTMLElement).closest("li[id^='fuzzyFinderMatch-']");
        if (!li) return;
        selectRow(li.id);
    }

    function onInput(e: Event): void {
        const ev = e as unknown as { inputType?: string; detail?: string };
        if ((ev.inputType && ev.inputType.startsWith("delete")) || (ev.detail && ev.detail.startsWith("delete"))) {
            input.value = "";
            search("");
        } else {
            search(input.value);
        }
    }
    function onChange(e: Event): void {
        if ((e as Event & { detail?: string }).detail === "enter") {
            void submit();
        }
    }
    function onKeydown(e: KeyboardEvent): void {
        let selectedEl: HTMLElement, selected: number, next: number;
        switch (e.key) {
            case "Enter":
                void submit();
                e.preventDefault();
                break;
            case "ArrowDown":
                selectedEl = document.querySelector("li.fuzzyFinderMatchSelected") as HTMLElement;
                selected = Number(selectedEl.id.slice(17));
                next = document.getElementById(`fuzzyFinderMatch-${selected + 1}`) ? selected + 1 : 0;
                selectRow(`fuzzyFinderMatch-${next}`);
                e.preventDefault();
                break;
            case "ArrowUp":
                selectedEl = document.querySelector("li.fuzzyFinderMatchSelected") as HTMLElement;
                selected = Number(selectedEl.id.slice(17));
                next = document.getElementById(`fuzzyFinderMatch-${selected - 1}`) ? selected - 1 : 0;
                selectRow(`fuzzyFinderMatch-${next}`);
                e.preventDefault();
                break;
            default:
            // Do nothing, input event will be triggered
        }
    }

    function setupInput(node: HTMLInputElement) {
        input = node;
        handle.input = node;
        search("");
        node.focus();
    }
    function setupResults(node: HTMLElement) {
        handle.results = node;
        node.addEventListener("click", onResultsClick);
    }

    if (!blocked) {
        w.keyboard.detach();
        handle.disp = disp;
        handle.search = search;
        handle.submit = submit;
    }
</script>

{#if !blocked}<Modal
        options={{
            type: "custom",
            title: "Fuzzy cwd file search",
            buttons: [{ label: "Select", action: () => w.activeFuzzyFinder.submit() }],
        }}
        onclose={() => {
            delete (w as Partial<typeof w>).activeFuzzyFinder;
            w.keyboard.attach();
            w.term[w.currentTerm]!.term.focus();
        }}
        handle={disp}
    ><input type="search" id="fuzzyFinder" placeholder="Search file in cwd..." use:setupInput oninput={onInput} onchange={onChange} onkeydown={onKeydown} /><ul id="fuzzyFinder-results" use:setupResults>{#each rows as row}<li id={row.id} class={row.selected ? "fuzzyFinderMatchSelected" : undefined}>{row.label}</li>{/each}</ul></Modal>{/if}
