// Filesystem row diff plan (Phase 12b). render() used to rebuild
// the whole listing via innerHTML on any change and re-run the
// sequential reveal animation (30ms + folder sound per entry —
// a 500-file directory took ~15s to finish appearing). The plan
// keys rows by identity so unchanged rows keep their DOM element
// (and scroll position), only new/changed rows animate, and
// vanished rows are removed. Classic-script lib: window global in
// the renderer, module.exports for unit tests.
(function () {
    /**
     * @param {Map<string, string>} previous key -> row HTML signature
     * @param {Array<{ key: string, html: string }>} next rows in display order
     * @returns {{ create: string[], changed: string[], reuse: string[], remove: string[] }}
     */
    function planRowDiff(previous, next) {
        const create = [];
        const changed = [];
        const reuse = [];
        const nextKeys = new Set();
        for (const row of next) {
            nextKeys.add(row.key);
            const prevHtml = previous.get(row.key);
            if (prevHtml === undefined) create.push(row.key);
            else if (prevHtml !== row.html) changed.push(row.key);
            else reuse.push(row.key);
        }
        const remove = [...previous.keys()].filter((key) => !nextKeys.has(key));
        return { create, changed, reuse, remove };
    }
    if (typeof window !== "undefined") {
        const w = /** @type {any} */ (window);
        w.planRowDiff = planRowDiff;
    }
    if (typeof module !== "undefined" && module.exports) {
        module.exports = { planRowDiff };
    }
})();
