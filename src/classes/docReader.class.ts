declare global {
    interface Window {
        DocReader: typeof DocReader;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

// Minimal shape of the lazily imported pdf.js module.
type PdfPage = {
    getViewport: (options: { scale: number }) => { width: number; height: number };
    render: (options: {
        canvasContext: CanvasRenderingContext2D | null;
        viewport: { width: number; height: number };
    }) => { promise: Promise<void> };
};
type PdfDocument = { numPages: number; getPage: (num: number) => Promise<PdfPage> };
type PdfLoadingTask = { promise: Promise<PdfDocument>; destroyed: boolean; destroy: () => Promise<void> };
type PdfjsLib = {
    GlobalWorkerOptions: { workerSrc: string };
    getDocument: (options: Record<string, unknown>) => PdfLoadingTask;
};

// DocReader — PDF viewer on pdf.js 6 (legacy build, minified entry;
// the packaged prune keeps only pdf.min.mjs + pdf.worker.min.mjs from
// legacy/build, plus cmaps/, standard_fonts/, wasm/ and iccs/).
// getDocument takes { data | url }; the loading task owns destroy().
// The file bytes come from main via the bridge (edex.fs.readFileBytes)
// so the same path works in dev and inside the packaged ASAR; the
// worker / standard-font / cMap assets resolve as file: URLs relative
// to the ui.html document base. The pdf.js module is imported lazily
// (dynamic import) so the ~1 MB parse cost is only paid when a PDF is
// actually opened; the ui.html classic <script> tag is gone.
export class DocReader {
    declare modalElementId: string;
    declare path: string;
    declare scale: number;
    declare pdfDoc: PdfDocument | null;
    declare loadingTask: PdfLoadingTask | null;
    declare pageNum: number;
    declare pageRendering: boolean;
    declare pageNumPending: number | null;
    declare zoom: number;
    declare destroyed: boolean;
    declare canvas: HTMLCanvasElement;
    declare context: CanvasRenderingContext2D | null;

    constructor(opts: { modalId: string; path: string }) {
        this.modalElementId = "modal_" + opts.modalId;
        this.path = opts.path;
        this.scale = 1;
        this.pdfDoc = null;
        this.loadingTask = null;
        this.pageNum = 1;
        this.pageRendering = false;
        this.pageNumPending = null;
        this.zoom = 100;
        this.destroyed = false;

        const modalElement = document.getElementById(this.modalElementId) as HTMLElement;
        this.canvas = modalElement.querySelector(".pdf_canvas") as HTMLCanvasElement;
        this.context = this.canvas.getContext("2d");

        (modalElement.querySelector(".previous_page") as HTMLElement).addEventListener("click", this.onPrevPage);
        (modalElement.querySelector(".next_page") as HTMLElement).addEventListener("click", this.onNextPage);
        (modalElement.querySelector(".zoom_in") as HTMLElement).addEventListener("click", this.zoomIn);
        (modalElement.querySelector(".zoom_out") as HTMLElement).addEventListener("click", this.zoomOut);

        // Fire-and-forget: the constructor stays synchronous (the
        // filesystem caller does not await it). Load errors are shown
        // in the modal instead of hanging it — see _load's catch.
        this._load().catch((err) => {
            console.warn("DocReader: failed to load PDF", err);
            const count = modalElement.querySelector(".page_count");
            if (count) count.textContent = "error";
        });
    }

    async _load(): Promise<void> {
        // Resolves against THIS script's URL (src/classes/), not the
        // document base — hence "../node_modules/...".
        // @ts-ignore -- pdf.min.mjs has no declarations under bundler resolution; PdfjsLib asserts the used shape
        const pdfjsLib = (await import("../node_modules/pdfjs-dist/legacy/build/pdf.min.mjs")) as unknown as PdfjsLib;
        if (this.destroyed) return;
        const base = document.baseURI;
        const assetUrl = (relPath: string): string => new URL("./node_modules/pdfjs-dist/" + relPath, base).href;
        pdfjsLib.GlobalWorkerOptions.workerSrc = assetUrl("legacy/build/pdf.worker.min.mjs");
        const data = await window.edex.fs.readFileBytes(this.path);
        if (this.destroyed) return;
        this.loadingTask = pdfjsLib.getDocument({
            data,
            standardFontDataUrl: assetUrl("standard_fonts/"),
            cMapUrl: assetUrl("cmaps/"),
            cMapPacked: true,
            // Without these the shipped wasm/ + iccs/ assets are dead
            // weight: ICC color spaces and JBIG2/JPEG2000 image
            // decoding warn and fall back. pdf.js degrades gracefully
            // if a fetch fails, so wiring them cannot break plain PDFs.
            wasmUrl: assetUrl("wasm/"),
            iccUrl: assetUrl("iccs/"),
        });
        this.pdfDoc = await this.loadingTask.promise;
        if (this.destroyed) return;
        (
            (document.getElementById(this.modalElementId) as HTMLElement).querySelector(".page_count") as HTMLElement
        ).textContent = String(this.pdfDoc.numPages);
        this.renderPage(this.pageNum);
    }

    // Called when the modal closes (wired in filesystem.class.js via
    // Modal.onclose). Safe to call before the load finishes or twice:
    // destroy() on an already-destroyed task throws, so it is guarded,
    // and a load aborted mid-flight rejects its promise, which the
    // render code tolerates (see renderPage's catch).
    async destroy(): Promise<void> {
        this.destroyed = true;
        if (this.loadingTask && !this.loadingTask.destroyed) {
            try {
                await this.loadingTask.destroy();
            } catch {
                // Aborted load / already-destroyed worker: nothing to do.
            }
        }
    }

    renderPage = async (num: number): Promise<void> => {
        if (this.destroyed || !this.pdfDoc) return;
        this.pageRendering = true;
        try {
            const page = await this.pdfDoc.getPage(num);
            const viewport = page.getViewport({ scale: this.scale });
            this.canvas.height = viewport.height;
            this.canvas.width = viewport.width;
            await page.render({ canvasContext: this.context, viewport }).promise;
        } catch (err) {
            // Loading aborted (modal closed mid-render) — not an error.
            if (!this.destroyed) console.warn("DocReader: render failed", err);
        } finally {
            this.pageRendering = false;
        }
        const numEl = document.getElementById(this.modalElementId);
        if (numEl) (numEl.querySelector(".page_num") as HTMLElement).textContent = String(num);
        if (this.pageNumPending !== null) {
            const pending = this.pageNumPending;
            this.pageNumPending = null;
            this.renderPage(pending);
        }
    };

    queueRenderPage = (num: number): void => {
        if (this.pageRendering) {
            this.pageNumPending = num;
        } else {
            this.renderPage(num);
        }
    };

    onPrevPage = (): void => {
        if (this.pageNum <= 1) {
            return;
        }
        this.pageNum--;
        this.queueRenderPage(this.pageNum);
    };

    onNextPage = (): void => {
        if (!this.pdfDoc || this.pageNum >= this.pdfDoc.numPages) {
            return;
        }
        this.pageNum++;
        this.queueRenderPage(this.pageNum);
    };

    zoomIn = (): void => {
        if (this.zoom >= 200) {
            return;
        }
        this.zoom = this.zoom + 10;
        this.canvas.style.transform = `scale(${this.zoom / 100})`;
        this.canvas.style.transformOrigin = "top left";
    };

    zoomOut = (): void => {
        if (this.zoom <= 50) {
            return;
        }
        this.zoom = this.zoom - 10;
        this.canvas.style.transform = `scale(${this.zoom / 100})`;
        this.canvas.style.transformOrigin = "top left";
    };
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `DocReader` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.DocReader = DocReader;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        DocReader,
    };
}
