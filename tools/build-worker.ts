// Bundle the sysinfo worker: Hutch bundles only the main
// entrypoint, so the Bun Worker file must ship as its own
// self-contained bundle (systeminformation included), copied to
// Resources/app/bun/siWorker.js by electrobun.config.ts.
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const result = await Bun.build({
    entrypoints: [path.join(root, "src/main/siWorker.ts")],
    outdir: path.join(root, "build/worker"),
    target: "bun",
    format: "esm",
    minify: !process.argv.includes("--dev"),
    naming: { entry: "siWorker.js" },
});
if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error("Bun.build failed: siWorker");
}
for (const out of result.outputs) {
    console.log(`bundle: ${path.basename(out.path)} ${(out.size / 1024).toFixed(1)} KiB`);
}
