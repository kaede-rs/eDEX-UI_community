// Shared polling helper: run fn on an interval, but never while the
// document is hidden (panels, charts and the globe all stop when the
// window is minimized / on another workspace). One copy of the guard
// instead of one per panel. Also parks the new state on
// window.edexState so new shared renderer state has a single home.

export interface StoppableChart {
    stop: () => void;
    start: () => void;
}

export function pollWhileVisible(fn: () => void, ms: number): ReturnType<typeof setInterval> {
    return setInterval(() => {
        if (!document.hidden) fn();
    }, ms);
}

export function stopChartsWhenHidden(charts: ReadonlyArray<StoppableChart>): void {
    document.addEventListener("visibilitychange", () => {
        charts.forEach((chart) => (document.hidden ? chart.stop() : chart.start()));
    });
}

// Lazy classic-script loader for heavy UMD bundles (howler,
// smoothie, xterm webgl addon): first use pays the parse cost,
// first paint does not. Cached per URL.
const loaded = new Map<string, Promise<Event>>();
export function loadScriptOnce(src: string): Promise<Event> {
    let pending = loaded.get(src);
    if (!pending) {
        pending = new Promise<Event>((resolve, reject) => {
            const script = document.createElement("script");
            script.src = src;
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
        loaded.set(src, pending);
    }
    return pending;
}

const loadedCss = new Map<string, Promise<void>>();
export function loadCssOnce(href: string): Promise<void> {
    let pending = loadedCss.get(href);
    if (!pending) {
        pending = new Promise<void>((resolve) => {
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = href;
            // Stylesheet load events are unreliable for
            // file:// in some Chromium builds (observed:
            // never fired, initUI hung). CSS applies when
            // it arrives regardless; never gate boot on it.
            const done = (): void => resolve();
            link.onload = done;
            link.onerror = done;
            setTimeout(done, 1500);
            document.head.appendChild(link);
        });
        loadedCss.set(href, pending);
    }
    return pending;
}

// Compat shim: classic-script renderer reads these off window until
// the renderer wiring phase switches it to module imports.
interface PollWhileVisibleWindow {
    edexState?: { pollWhileVisible?: typeof pollWhileVisible } & Record<string, unknown>;
    pollWhileVisible: typeof pollWhileVisible;
    stopChartsWhenHidden: typeof stopChartsWhenHidden;
    loadScriptOnce: typeof loadScriptOnce;
    loadCssOnce: typeof loadCssOnce;
}
if (typeof window !== "undefined") {
    const w = window as unknown as PollWhileVisibleWindow;
    const state = w.edexState || (w.edexState = {});
    w.pollWhileVisible = pollWhileVisible;
    w.stopChartsWhenHidden = stopChartsWhenHidden;
    w.loadScriptOnce = loadScriptOnce;
    w.loadCssOnce = loadCssOnce;
    state.pollWhileVisible = pollWhileVisible;
}
