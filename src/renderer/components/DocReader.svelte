<script lang="ts">
    // Svelte port of classes/docReader.class.ts plus the modal markup
    // filesystem.class.ts used to inject as an HTML string. Markup,
    // classes and control wiring are identical; no <style> (global
    // CSS untouched). pdf.js is still lazy dynamic-imported and the
    // file bytes still come from main via edex.fs.readFileBytes.
    import { onDestroy, onMount } from "svelte";

    type Icon = { width: number; height: number; svg: string };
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

    let {
        path,
        icons,
        iconcolor,
    }: { path: string; icons: Record<string, Icon>; iconcolor: string } = $props();

    const w = window;

    let canvas: HTMLCanvasElement;
    let pageNumEl: HTMLElement;
    let pageCountEl: HTMLElement;

    const scale = 1;
    let pdfDoc: PdfDocument | null = null;
    let loadingTask: PdfLoadingTask | null = null;
    let pageNum = 1;
    let pageRendering = false;
    let pageNumPending: number | null = null;
    let zoom = 100;
    let destroyed = false;

    async function load(): Promise<void> {
        // Runtime-relative to the view bundle root (main.js),
        // where build-view copies pdfjs-dist; marked external in
        // Bun.build so it stays a lazy dynamic import.
        const pdfjsSpecifier = "./node_modules/pdfjs-dist/legacy/build/pdf.min.mjs";
        const pdfjsLib = (await import(/* @vite-ignore */ pdfjsSpecifier)) as unknown as PdfjsLib;
        if (destroyed) return;
        const base = document.baseURI;
        const assetUrl = (relPath: string): string => new URL("./node_modules/pdfjs-dist/" + relPath, base).href;
        pdfjsLib.GlobalWorkerOptions.workerSrc = assetUrl("legacy/build/pdf.worker.min.mjs");
        const data = await w.edex.fs.readFileBytes(path);
        if (destroyed) return;
        loadingTask = pdfjsLib.getDocument({
            data,
            standardFontDataUrl: assetUrl("standard_fonts/"),
            cMapUrl: assetUrl("cmaps/"),
            cMapPacked: true,
            wasmUrl: assetUrl("wasm/"),
            iccUrl: assetUrl("iccs/"),
        });
        pdfDoc = await loadingTask.promise;
        if (destroyed) return;
        pageCountEl.textContent = String(pdfDoc.numPages);
        renderPage(pageNum);
    }

    export async function destroy(): Promise<void> {
        destroyed = true;
        if (loadingTask && !loadingTask.destroyed) {
            try {
                await loadingTask.destroy();
            } catch {
                // Aborted load / already-destroyed worker.
            }
        }
    }

    async function renderPage(num: number): Promise<void> {
        if (destroyed || !pdfDoc) return;
        pageRendering = true;
        try {
            const page = await pdfDoc.getPage(num);
            const viewport = page.getViewport({ scale });
            canvas.height = viewport.height;
            canvas.width = viewport.width;
            await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
        } catch (err) {
            if (!destroyed) console.warn("DocReader: render failed", err);
        } finally {
            pageRendering = false;
        }
        if (pageNumEl) pageNumEl.textContent = String(num);
        if (pageNumPending !== null) {
            const pending = pageNumPending;
            pageNumPending = null;
            renderPage(pending);
        }
    }

    function queueRenderPage(num: number): void {
        if (pageRendering) pageNumPending = num;
        else renderPage(num);
    }

    function onPrevPage(): void {
        if (pageNum <= 1) return;
        pageNum--;
        queueRenderPage(pageNum);
    }

    function onNextPage(): void {
        if (!pdfDoc || pageNum >= pdfDoc.numPages) return;
        pageNum++;
        queueRenderPage(pageNum);
    }

    function zoomIn(): void {
        if (zoom >= 200) return;
        zoom = zoom + 10;
        canvas.style.transform = `scale(${zoom / 100})`;
        canvas.style.transformOrigin = "top left";
    }

    function zoomOut(): void {
        if (zoom <= 50) return;
        zoom = zoom - 10;
        canvas.style.transform = `scale(${zoom / 100})`;
        canvas.style.transformOrigin = "top left";
    }

    onMount(() => {
        load().catch((err) => {
            console.warn("DocReader: failed to load PDF", err);
            if (pageCountEl) pageCountEl.textContent = "error";
        });
    });

    onDestroy(() => {
        void destroy();
    });
</script>

<div><div class="pdf_options"><button class="zoom_in" onclick={zoomIn}><svg viewBox="0 0 {icons['zoom-in']!.width} {icons['zoom-in']!.height}" fill={iconcolor}>{@html icons['zoom-in']!.svg}</svg></button><button class="zoom_out" onclick={zoomOut}><svg viewBox="0 0 {icons['zoom-out']!.width} {icons['zoom-out']!.height}" fill={iconcolor}>{@html icons['zoom-out']!.svg}</svg></button><button class="previous_page" onclick={onPrevPage}><svg viewBox="0 0 {icons['backwards']!.width} {icons['backwards']!.height}" fill={iconcolor}>{@html icons['backwards']!.svg}</svg></button><span>Page: <span class="page_num" bind:this={pageNumEl}></span></span><span>/</span> <span class="page_count" bind:this={pageCountEl}></span><button class="next_page" onclick={onNextPage}><svg viewBox="0 0 {icons['forwards']!.width} {icons['forwards']!.height}" fill={iconcolor}>{@html icons['forwards']!.svg}</svg></button></div><div class="pdf_container fsDisp_mediaDisp"><canvas class="pdf_canvas" bind:this={canvas}></canvas></div></div>
