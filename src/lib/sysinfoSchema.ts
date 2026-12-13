// valibot boundary schema for systeminformation calls: only
// methods the UI calls, networkStats is the one call with an
// argument. Replaced lib/sysinfoPolicy.js (migration Phase 2);
// validateSysinfoCall/NO_ARG_METHODS below are the throwing
// compatibility surface its callers and tests still use. The input
// shape is { type, args } (validateSysinfoCall takes them as two
// parameters); the output args are normalized the same way it
// returns them ([] or [iface]).
//
// Keep SYSINFO_NO_ARG_METHODS in sync with window.si.* call sites.
import * as v from "valibot";

export const SYSINFO_NO_ARG_METHODS = [
    "battery",
    "blockDevices",
    "chassis",
    "cpu",
    "cpuCurrentSpeed",
    "cpuTemperature",
    "currentLoad",
    "fsSize",
    "mem",
    "networkConnections",
    "networkInterfaces",
    "processes",
    // Internal trimmed views of processes() (main-side transform,
    // never dispatched to systeminformation under these names):
    "processesTop",
    "processesAggTop",
    "processesCount",
    "system",
] as const;

// An interface name from networkInterfaces().
const IFACE_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;
const argsMessage = "sysinfo arguments must be an array";
const networkStatsMessage = "sysinfo.networkStats argument must be an interface name";

export const sysinfoCallSchema = v.variant(
    "type",
    [
        ...SYSINFO_NO_ARG_METHODS.map((method) =>
            v.strictObject({
                type: v.literal(method),
                args: v.pipe(
                    v.array(v.unknown(), argsMessage),
                    v.maxLength(0, `sysinfo.${method} takes no arguments`),
                    v.transform((): [] => [])
                ),
            })
        ),
        v.strictObject({
            type: v.literal("networkStats"),
            args: v.pipe(
                v.array(v.unknown(), argsMessage),
                // No argument (or a nullish first argument) means
                // all interfaces, whatever follows it.
                v.check(
                    (args) =>
                        args.length === 0 ||
                        args[0] === undefined ||
                        args[0] === null ||
                        (args.length === 1 && typeof args[0] === "string" && IFACE_PATTERN.test(args[0])),
                    networkStatsMessage
                ),
                v.transform((args): [] | [string] =>
                    args.length === 1 && typeof args[0] === "string" ? [args[0]] : []
                )
            ),
        }),
    ],
    // A string discriminator that matched no branch is a disallowed
    // method; anything else never was a method name.
    (issue) =>
        typeof issue.input === "string" && issue.path
            ? `sysinfo method not allowed: ${issue.input}`
            : "sysinfo method must be a string"
);

export type SysinfoCall = v.InferOutput<typeof sysinfoCallSchema>;

export function safeParseSysinfoCall(type: unknown, args: unknown) {
    return v.safeParse(sysinfoCallSchema, { type, args });
}

export const NO_ARG_METHODS = new Set<string>(SYSINFO_NO_ARG_METHODS);

// Throwing compatibility surface for the deleted
// lib/sysinfoPolicy.js. The type/args guards run before the schema
// so a multi-fault call throws the same first message the
// hand-written validator threw (it checked argument shape before
// method allowlisting; the variant schema reports the method
// first).
export function validateSysinfoCall(type: unknown, args: unknown): [] | [string] {
    if (typeof type !== "string") throw new Error("sysinfo method must be a string");
    if (!Array.isArray(args)) throw new Error("sysinfo arguments must be an array");
    const result = safeParseSysinfoCall(type, args);
    if (!result.success) throw new Error(result.issues[0].message);
    return result.output.args;
}
