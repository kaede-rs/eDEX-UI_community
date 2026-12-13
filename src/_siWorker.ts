// systeminformation worker, run via Electron utilityProcess.fork
// The old cluster.fork() workers relied on
// ELECTRON_RUN_AS_NODE, which the packaged RunAsNode fuse disables
// — utilityProcess is the supported replacement and also lighter
// than a full Electron process per worker.
import * as si from "systeminformation";
import { safeParseSysinfoCall } from "./lib/sysinfoSchema.js";
// Type-only: loads Electron's process.parentPort augmentation.
import type {} from "electron";

process.parentPort.on("message", async (event) => {
    const msg = event.data as { id?: unknown; type: unknown; arg?: unknown } | null;
    try {
        // Defense in depth: re-validate in the worker so a
        // compromised primary message cannot call arbitrary si
        // properties either. The valibot schema throws the same
        // messages lib/sysinfoPolicy.js did (unit-tested parity).
        const parsed = safeParseSysinfoCall(msg!.type, msg!.arg === undefined ? [] : [msg!.arg]);
        if (!parsed.success) throw new Error(parsed.issues[0].message);
        const method = (si as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[
            parsed.output.type
        ] as (...args: unknown[]) => Promise<unknown>;
        const res = await method(...parsed.output.args);
        process.parentPort.postMessage({ id: msg!.id, res });
    } catch (err) {
        if (msg && msg.id !== undefined) {
            process.parentPort.postMessage({
                id: msg.id,
                error: String(err instanceof Error ? err.message : err),
            });
        }
    }
});
