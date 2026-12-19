// Component mount tests: Clock / Sysinfo / Toplist rendered in
// happy-dom with stubbed window globals. These pin the DOM shape
// (ids, classes, child order) the global CSS positional selectors
// depend on, so a component refactor cannot silently shift the
// layout. Components are bundled with the same svelte plugin the
// view build uses (tools/svelte-plugin.ts).
import { test, beforeAll, afterAll } from "bun:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Window } from "happy-dom";
import { sveltePlugin } from "../../tools/svelte-plugin.ts";

const root = new URL("../../", import.meta.url).pathname;
let dom;
let mount;
let unmount;
let flushSync;
let Clock;
let Sysinfo;
let Toplist;
let outdir;

function stubGlobals() {
    const w = dom.window;
    w.settings = { clockHours: 24, excludeThreadsFromToplist: false };
    w.theme = { r: 170, g: 207, b: 209 };
    w.mods = { netstat: { offline: false, iface: "eth0" } };
    w.edexAppInfo = { platform: "linux" };
    w.edex = { app: { getUptime: async () => 90061 } };
    w.si = {
        battery: async () => ({ hasBattery: false, isCharging: false, acConnected: true, percent: 100 }),
        processesTop: async () => ({
            list: [
                {
                    pid: 2,
                    name: "beta",
                    user: "u",
                    cpu: 1.24,
                    mem: 0.5,
                    state: "running",
                    started: "",
                    runtime: new Date(),
                },
                {
                    pid: 1,
                    name: "alpha",
                    user: "u",
                    cpu: 9.96,
                    mem: 2.04,
                    state: "running",
                    started: "",
                    runtime: new Date(),
                },
            ],
        }),
        processesAggTop: async () => ({ list: [] }),
        processes: async () => ({ list: [] }),
    };
    w._escapeHtml = (text) => String(text);
}

beforeAll(async () => {
    dom = new Window({ url: "views://mainview/index.html" });
    // Svelte's client runtime reads DOM constructors off globalThis.
    for (const key of [
        "window",
        "document",
        "Node",
        "Element",
        "HTMLElement",
        "Text",
        "Comment",
        "DocumentFragment",
        "MutationObserver",
        "getComputedStyle",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "Event",
        "CustomEvent",
        "navigator",
    ]) {
        globalThis[key] = dom.window[key] ?? dom[key];
    }
    globalThis.window = dom.window;
    stubGlobals();

    // Under build/ (gitignored) so "svelte" resolves from the
    // repo node_modules; a /tmp entry cannot.
    fs.mkdirSync(path.join(root, "build"), { recursive: true });
    outdir = fs.mkdtempSync(path.join(root, "build", "components-test-"));
    // One bundle for components + svelte runtime: two svelte
    // copies break mount (assign_nodes), and an external svelte
    // would not resolve from the temp outdir.
    const entry = path.join(outdir, "entry.js");
    fs.writeFileSync(
        entry,
        [
            'export { mount, unmount, flushSync } from "svelte";',
            `export { default as Clock } from ${JSON.stringify(path.join(root, "src/renderer/components/Clock.svelte"))};`,
            `export { default as Sysinfo } from ${JSON.stringify(path.join(root, "src/renderer/components/Sysinfo.svelte"))};`,
            `export { default as Toplist } from ${JSON.stringify(path.join(root, "src/renderer/components/Toplist.svelte"))};`,
        ].join("\n")
    );
    // Bundle into a subdir: Bun >= 1.5 refuses to overwrite the
    // entry file itself (entry.js in, entry.js out).
    const bundleDir = path.join(outdir, "dist");
    const result = await Bun.build({
        entrypoints: [entry],
        outdir: bundleDir,
        target: "browser",
        format: "esm",
        plugins: [sveltePlugin()],
    });
    assert.equal(result.success, true, result.logs.map(String).join("\n"));
    ({ mount, unmount, flushSync, Clock, Sysinfo, Toplist } = await import(path.join(bundleDir, "entry.js")));
});

afterAll(async () => {
    await dom.happyDOM.close();
    fs.rmSync(outdir, { recursive: true, force: true });
});

function mountInto(Component) {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const instance = flushSync(() => mount(Component, { target }));
    return { target, instance };
}

test("Clock renders #mod_clock with span/em digit markup", async () => {
    const { target, instance } = mountInto(Clock);
    const clock = target.querySelector("#mod_clock");
    assert.ok(clock, "mod_clock exists");
    assert.equal(clock.getAttribute("class"), null); // Svelte drops empty class
    const text = target.querySelector("#mod_clock_text");
    assert.ok(text, "mod_clock_text exists");
    // HH:MM:SS, digits in <span>, colons in <em> (24h stub).
    assert.match(
        text.innerHTML,
        /^(<span>\d<\/span>){2}<em>:<\/em>(<span>\d<\/span>){2}<em>:<\/em>(<span>\d<\/span>){2}$/
    );
    assert.equal(instance.isTwelveHours(), false);
    assert.ok(instance.getLastTime() instanceof Date);
    instance.updateClock();
    flushSync(() => {});
    assert.match(text.textContent, /^\d{2}:\d{2}:\d{2}$/);
    await unmount(instance);
});

test("Clock 12h mode carries mod_clock_twelve and AM/PM span", async () => {
    dom.window.settings.clockHours = 12;
    try {
        const { target, instance } = mountInto(Clock);
        const clock = target.querySelector("#mod_clock");
        assert.equal(clock.getAttribute("class"), "mod_clock_twelve");
        assert.match(target.querySelector("#mod_clock_text").textContent, /^\d{2}:\d{2}:\d{2}(AM|PM)$/);
        assert.equal(instance.isTwelveHours(), true);
        await unmount(instance);
    } finally {
        dom.window.settings.clockHours = 24;
    }
});

test("Sysinfo renders year/uptime/type/power blocks in order", async () => {
    const { target, instance } = mountInto(Sysinfo);
    const panel = target.querySelector("#mod_sysinfo");
    assert.ok(panel, "mod_sysinfo exists");
    const blocks = [...panel.children];
    assert.equal(blocks.length, 4);
    assert.equal(blocks[0].querySelector("h1").textContent, String(new Date().getFullYear()));
    assert.match(blocks[0].querySelector("h2").textContent, /^[A-Z]{3} \d{1,2}$/);
    assert.equal(blocks[1].querySelector("h1").textContent, "UPTIME");
    assert.equal(blocks[2].querySelector("h1").textContent, "TYPE");
    assert.equal(blocks[2].querySelector("h2").textContent, "linux");
    assert.equal(blocks[3].querySelector("h1").textContent, "POWER");
    // Async uptime/battery resolve from the stubs.
    await new Promise((resolve) => setTimeout(resolve, 20));
    flushSync(() => {});
    assert.match(blocks[1].querySelector("h2").textContent, /^1d01:01$/);
    assert.equal(blocks[3].querySelector("h2").textContent, "ON");
    await unmount(instance);
});

test("Toplist renders sorted top rows into #mod_toplist_table", async () => {
    const { target, instance } = mountInto(Toplist);
    const panel = target.querySelector("#mod_toplist");
    assert.ok(panel, "mod_toplist exists");
    assert.equal(panel.querySelector("h1").textContent, "TOP PROCESSESPID | NAME | CPU | MEM");
    const table = target.querySelector("#mod_toplist_table");
    assert.ok(table, "mod_toplist_table exists");
    instance.updateList();
    await new Promise((resolve) => setTimeout(resolve, 20));
    flushSync(() => {});
    const rows = [...table.querySelectorAll("tr")];
    assert.equal(rows.length, 2);
    // Sorted by cpu desc; cells pid | name(strong) | cpu% | mem%.
    assert.deepEqual(
        [...rows[0].children].map((td) => td.textContent),
        ["1", "alpha", "10%", "2%"]
    );
    assert.equal(rows[0].children[1].querySelector("strong").textContent, "alpha");
    assert.deepEqual(
        [...rows[1].children].map((td) => td.textContent),
        ["2", "beta", "1.2%", "0.5%"]
    );
    await unmount(instance);
});
