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
class DocReader {
    constructor(opts) {
        this.modalElementId = "modal_" + opts.modalId;
        this.path = opts.path;
        this.scale = 1;
        this.pdfDoc = /** @type {any} */ (null);
        this.loadingTask = /** @type {any} */ (null);
        this.pageNum = 1;
        this.pageRendering = false;
        this.pageNumPending = /** @type {any} */ (null);
        this.zoom = 100;
        this.destroyed = false;

        const modalElement = /** @type {any} */ (document.getElementById(this.modalElementId));
        this.canvas = modalElement.querySelector(".pdf_canvas");
        this.context = this.canvas.getContext("2d");

        modalElement.querySelector(".previous_page").addEventListener("click", this.onPrevPage);
        modalElement.querySelector(".next_page").addEventListener("click", this.onNextPage);
        modalElement.querySelector(".zoom_in").addEventListener("click", this.zoomIn);
        modalElement.querySelector(".zoom_out").addEventListener("click", this.zoomOut);

        // Fire-and-forget: the constructor stays synchronous (the
        // filesystem caller does not await it). Load errors are shown
        // in the modal instead of hanging it — see _load's catch.
        this._load().catch((err) => {
            console.warn("DocReader: failed to load PDF", err);
            const count = modalElement.querySelector(".page_count");
            if (count) count.textContent = "error";
        });
    }

    async _load() {
        // Resolves against THIS script's URL (src/classes/), not the
        // document base — hence "../node_modules/...".
        const pdfjsLib = await import("../node_modules/pdfjs-dist/legacy/build/pdf.min.mjs");
        if (this.destroyed) return;
        const base = document.baseURI;
        const assetUrl = (relPath) => new URL("./node_modules/pdfjs-dist/" + relPath, base).href;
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
        /** @type {any} */ (document.getElementById(this.modalElementId)).querySelector(".page_count").textContent =
            this.pdfDoc.numPages;
        this.renderPage(this.pageNum);
    }

    // Called when the modal closes (wired in filesystem.class.js via
    // Modal.onclose). Safe to call before the load finishes or twice:
    // destroy() on an already-destroyed task throws, so it is guarded,
    // and a load aborted mid-flight rejects its promise, which the
    // render code tolerates (see renderPage's catch).
    async destroy() {
        this.destroyed = true;
        if (this.loadingTask && !this.loadingTask.destroyed) {
            try {
                await this.loadingTask.destroy();
            } catch {
                // Aborted load / already-destroyed worker: nothing to do.
            }
        }
    }

    renderPage = async (num) => {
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
        if (numEl) /** @type {any} */ (numEl).querySelector(".page_num").textContent = num;
        if (this.pageNumPending !== null) {
            const pending = this.pageNumPending;
            this.pageNumPending = /** @type {any} */ (null);
            this.renderPage(pending);
        }
    };

    queueRenderPage = (num) => {
        if (this.pageRendering) {
            this.pageNumPending = num;
        } else {
            this.renderPage(num);
        }
    };

    onPrevPage = () => {
        if (this.pageNum <= 1) {
            return;
        }
        this.pageNum--;
        this.queueRenderPage(this.pageNum);
    };

    onNextPage = () => {
        if (!this.pdfDoc || this.pageNum >= this.pdfDoc.numPages) {
            return;
        }
        this.pageNum++;
        this.queueRenderPage(this.pageNum);
    };

    zoomIn = () => {
        if (this.zoom >= 200) {
            return;
        }
        this.zoom = this.zoom + 10;
        this.canvas.style.transform = `scale(${this.zoom / 100})`;
        this.canvas.style.transformOrigin = "top left";
    };

    zoomOut = () => {
        if (this.zoom <= 50) {
            return;
        }
        this.zoom = this.zoom - 10;
        this.canvas.style.transform = `scale(${this.zoom / 100})`;
        this.canvas.style.transformOrigin = "top left";
    };
}

// Guarded: after the bridge flip the renderer has no `module` global
// (sandboxed); the class is loaded via <script> and used as bare
// `DocReader`.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        DocReader,
    };
}
