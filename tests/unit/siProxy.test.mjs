// siProxy fallback poisoning: a transient sysinfo timeout must
// not pin the shape-safe fallback in the TTL cache (cpu's TTL is
// 1h; cores: 0 broke the CPU panel for the whole session).
import { describe, expect, test } from "bun:test";

let cpuCalls = 0;
globalThis.window = {
    edex: {
        sysinfo: {
            onUpdate: () => {},
            subscribe: () => {},
            setActive: () => {},
            setIface: () => {},
            call: async (type) => {
                if (type === "cpu") {
                    cpuCalls++;
                    if (cpuCalls === 1) throw new Error("systeminformation.cpu timed out after 15000ms");
                    return { manufacturer: "AMD", brand: "EPYC", cores: 4, physicalCores: 4 };
                }
                throw new Error(`unexpected sysinfo call: ${type}`);
            },
        },
    },
};
globalThis.document = { hidden: false, addEventListener: () => {} };

const { initSystemInformationProxy } = await import("../../src/renderer/siProxy.ts");
initSystemInformationProxy();

describe("siProxy fallbacks", () => {
    test("timed-out cpu() fallback is not cached for the 1h TTL", async () => {
        const first = await window.si.cpu();
        expect(first.cores).toBe(0);
        const second = await window.si.cpu();
        expect(second.cores).toBe(4);
        expect(cpuCalls).toBe(2);
        // Successful result is cached as before.
        const third = await window.si.cpu();
        expect(third.cores).toBe(4);
        expect(cpuCalls).toBe(2);
    });

    test("cpuTemperature fallback matches the real null shape", async () => {
        const temp = await window.si.cpuTemperature();
        expect(temp.max).toBeNull();
        const speed = await window.si.cpuCurrentSpeed();
        expect(speed.avg).toBe(0);
        expect(speed.max).toBe(0);
    });
});
