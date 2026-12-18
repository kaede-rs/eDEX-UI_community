// Shared polling helper: run fn on an interval, but never while the
// document is hidden (panels, charts and the globe all stop when the
// window is minimized / on another workspace). One copy of the guard
// instead of one per panel.

export interface StoppableChart {
    stop: () => void;
    start: () => void;
}

export interface PollHandle {
    clear: () => void;
}

// The interval itself is cleared while hidden (no wakeups at all
// on another workspace) and restarted on return, with one
// immediate run so panels are fresh when seen again instead of
// up to `ms` stale. Cadence while visible is unchanged.
export function pollWhileVisible(fn: () => void, ms: number): PollHandle {
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = (): void => {
        timer ??= setInterval(fn, ms);
    };
    const stop = (): void => {
        if (timer !== undefined) {
            clearInterval(timer);
            timer = undefined;
        }
    };
    const onVisibilityChange = (): void => {
        if (document.hidden) {
            stop();
        } else {
            fn();
            start();
        }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (!document.hidden) start();
    return {
        clear: () => {
            document.removeEventListener("visibilitychange", onVisibilityChange);
            stop();
        },
    };
}

// Returns the cleanup: callers must invoke it on destroy, or the
// listener (and the charts it closes over) outlive the panel.
export function stopChartsWhenHidden(charts: ReadonlyArray<StoppableChart>): () => void {
    const onVisibilityChange = (): void => {
        charts.forEach((chart) => (document.hidden ? chart.stop() : chart.start()));
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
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
