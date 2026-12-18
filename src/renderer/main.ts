// View entry (Bun.build bundle): edex adapter first
// (window.edex), then boot.ts (publishes helpers/listeners),
// then App mounts the boot screen and boot() runs. Lib helpers
// are plain module imports at their call sites.
import "./edexAdapter.js";
import { flushSync, mount } from "svelte";
import App from "./App.svelte";
import { boot, reportBootFailure } from "./boot.js";

flushSync(() => mount(App, { target: document.body }));
boot().catch(reportBootFailure);
