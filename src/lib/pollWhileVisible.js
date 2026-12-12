// Shared polling helper: run fn on an interval, but never while the
// document is hidden (panels, charts and the globe all stop when the
// window is minimized / on another workspace). One copy of the guard
// instead of one per panel. Also parks the new state on
// window.edexState so new shared renderer state has a single home.
(function () {
    function pollWhileVisible(fn, ms) {
        return setInterval(() => {
            if (!document.hidden) fn();
        }, ms);
    }
    function stopChartsWhenHidden(charts) {
        document.addEventListener("visibilitychange", () => {
            charts.forEach((chart) => (document.hidden ? chart.stop() : chart.start()));
        });
    }
    // Lazy classic-script loader for heavy UMD bundles (howler,
    // smoothie, xterm webgl addon): first use pays the parse cost,
    // first paint does not. Cached per URL.
    const loaded = new Map();
    function loadScriptOnce(src) {
        if (!loaded.has(src)) {
            loaded.set(
                src,
                new Promise((resolve, reject) => {
                    const script = document.createElement("script");
                    script.src = src;
                    script.onload = resolve;
                    script.onerror = reject;
                    document.head.appendChild(script);
                })
            );
        }
        return loaded.get(src);
    }
    if (typeof window !== "undefined") {
        const w = /** @type {any} */ (window);
        w.edexState = w.edexState || {};
        w.pollWhileVisible = pollWhileVisible;
        w.stopChartsWhenHidden = stopChartsWhenHidden;
        w.loadScriptOnce = loadScriptOnce;
        w.edexState.pollWhileVisible = pollWhileVisible;
    }
    if (typeof module !== "undefined" && module.exports) {
        module.exports = { pollWhileVisible, stopChartsWhenHidden, loadScriptOnce };
    }
})();
