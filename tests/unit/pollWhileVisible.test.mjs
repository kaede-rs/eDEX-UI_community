// pollWhileVisible clears its interval while hidden (no wakeups
// on another workspace), restarts with one immediate run on
// return, and clear() removes both timer and listener.
// stopChartsWhenHidden's cleanup must detach its listener so
// destroyed panels do not accumulate handlers.
import { describe, expect, test } from "bun:test";

const listeners = new Map();
globalThis.document = {
    hidden: false,
    addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
};
const setHidden = (hidden) => {
    document.hidden = hidden;
    for (const fn of [...(listeners.get("visibilitychange") ?? [])]) fn();
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const { pollWhileVisible, stopChartsWhenHidden } = await import("../../src/lib/pollWhileVisible.ts");

describe("pollWhileVisible", () => {
    test("ticks while visible, stops while hidden, immediate run on return", async () => {
        let calls = 0;
        const handle = pollWhileVisible(() => calls++, 20);
        await sleep(55);
        const visibleCalls = calls;
        expect(visibleCalls).toBeGreaterThanOrEqual(2);

        setHidden(true);
        await sleep(55);
        expect(calls).toBe(visibleCalls);

        setHidden(false);
        expect(calls).toBe(visibleCalls + 1); // immediate run
        await sleep(45);
        expect(calls).toBeGreaterThan(visibleCalls + 1);

        handle.clear();
        const afterClear = calls;
        setHidden(true);
        setHidden(false);
        await sleep(45);
        expect(calls).toBe(afterClear);
        expect(listeners.get("visibilitychange").size).toBe(0);
    });

    test("starting hidden does not tick until visible", async () => {
        document.hidden = true;
        let calls = 0;
        const handle = pollWhileVisible(() => calls++, 20);
        await sleep(45);
        expect(calls).toBe(0);
        setHidden(false);
        expect(calls).toBe(1);
        handle.clear();
    });
});

describe("stopChartsWhenHidden", () => {
    test("cleanup detaches the listener", () => {
        const events = [];
        const chart = { stop: () => events.push("stop"), start: () => events.push("start") };
        const cleanup = stopChartsWhenHidden([chart]);
        setHidden(true);
        setHidden(false);
        expect(events).toEqual(["stop", "start"]);
        cleanup();
        setHidden(true);
        setHidden(false);
        expect(events).toEqual(["stop", "start"]);
        expect(listeners.get("visibilitychange").size).toBe(0);
    });
});
