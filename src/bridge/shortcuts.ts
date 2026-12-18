// Shortcuts namespace of the window.edex bridge: main registers
// global shortcuts and forwards triggers; shell-command shortcuts
// not in shortcuts.json need main confirmation first.
import { shellShortcutsConfirmationDetail } from "../lib/confirmPolicy.js";
import { MAX_SHORTCUTS, createShortcutsCapper } from "../lib/shortcutsPolicy.js";
import { invoke } from "./context.js";
import type { BridgeContext } from "./context.js";

// Renderer-supplied shortcut descriptor; fields stay unknown
// until the per-entry guards in registerAll narrow them.
interface ShortcutDescriptor {
    trigger?: unknown;
    action?: unknown;
    type?: unknown;
    enabled?: unknown;
    [key: string]: unknown;
}

export function registerShortcutsBridge(ctx: BridgeContext): void {
    const { readJsonFile, confirmInMain, reject, log: signale } = ctx;
    const { shortcutsFile } = ctx.paths;
    const capShortcuts = createShortcutsCapper((message) => signale.warn(message));
    // global shortcuts: main registers them (globalShortcut) and forwards the
    // triggered shortcut descriptor to the renderer, which owns the action
    // (app shortcut dispatch or writing a shell command to the active tab).
    // Validated: trigger is a string, type is "app" or "shell", app
    // actions are in the allowlist (TAB_X expands to TAB_1..TAB_5, replacing
    // the first "X" in the trigger, exactly as the renderer used to), shell
    // actions are arbitrary command strings main never executes. Failed
    // registrations are reported per-trigger, not fatal. The full descriptor
    // (not just action/shellCommand) is forwarded on trigger: the renderer
    // needs `type` and `linebreak` to dispatch, and the design's
    // (action, shellCommand) signature drops both.
    const APP_SHORTCUT_ACTIONS = [
        "COPY",
        "PASTE",
        "NEXT_TAB",
        "PREVIOUS_TAB",
        "TAB_1",
        "TAB_2",
        "TAB_3",
        "TAB_4",
        "TAB_5",
        "SETTINGS",
        "SHORTCUTS",
        "FUZZY_SEARCH",
        "FS_LIST_VIEW",
        "FS_DOTFILES",
        "KB_PASSMODE",
        "DEV_DEBUG",
        "DEV_RELOAD",
    ];
    invoke("shortcuts", "registerAll", async (shortcuts) => {
        if (!Array.isArray(shortcuts)) {
            reject(`shortcuts must be an array of at most ${MAX_SHORTCUTS} entries`);
        }
        // Over-cap truncates (warn once) instead of rejecting, so
        // an oversized shortcuts.json cannot block registration.
        const capped = capShortcuts(shortcuts as ShortcutDescriptor[]);
        let onDiskShortcuts: unknown[] = [];
        try {
            const parsed = readJsonFile(shortcutsFile);
            if (Array.isArray(parsed)) onDiskShortcuts = parsed;
        } catch {
            onDiskShortcuts = [];
        }
        const shortcutDetail = shellShortcutsConfirmationDetail(onDiskShortcuts, capped);
        if (
            shortcutDetail &&
            !(await confirmInMain(
                "Allow new shell shortcut?",
                `The UI requested registering shell-command shortcut(s) not in shortcuts.json:\n\n${shortcutDetail}`
            ))
        ) {
            reject("shell shortcut registration cancelled by user");
        }
        ctx.unregisterAllGlobalShortcuts();
        const registered: string[] = [];
        const failed: string[] = [];
        // One batch, one claim per trigger: a duplicate later in
        // the list is reported failed instead of silently
        // overwriting the earlier registration (Electron parity).
        // Re-registering across batches still replaces, via the
        // unregisterAll above.
        const claimed = new Set<string>();
        for (const s of capped) {
            if (
                !s ||
                typeof s !== "object" ||
                typeof s.trigger !== "string" ||
                s.trigger.length > 64 ||
                s.enabled === false
            )
                continue;
            // Accelerator charset: modifier/key names and common
            // punctuation keys only — no spaces, controls or quotes
            // reach GlobalShortcut.register, and no empty segments
            // ("Ctrl++K", trailing "+").
            if (
                !/^[A-Za-z0-9+._\-,/;'[\]=`~]+$/.test(s.trigger) ||
                s.trigger.startsWith("+") ||
                s.trigger.endsWith("+") ||
                s.trigger.includes("++")
            ) {
                failed.push(s.trigger);
                continue;
            }
            if (typeof s.action === "string" && s.action.length > 4096) {
                failed.push(s.trigger as string);
                continue;
            }
            if (s.type !== "app" && s.type !== "shell") {
                failed.push(s.trigger as string);
                continue;
            }
            if (s.type === "app" && s.action !== "TAB_X" && !APP_SHORTCUT_ACTIONS.includes(s.action as string)) {
                failed.push(s.trigger as string);
                continue;
            }
            if (s.type === "shell" && typeof s.action !== "string") {
                failed.push(s.trigger as string);
                continue;
            }
            // Expand TAB_X into five registrations (TAB_1..TAB_5), same as the
            // renderer used to do in registerKeyboardShortcuts().
            const expansions =
                s.type === "app" && s.action === "TAB_X"
                    ? [1, 2, 3, 4, 5].map((i) => ({
                          trigger: (s.trigger as string).replace("X", String(i)),
                          descriptor: { ...s, action: `TAB_${i}` },
                      }))
                    : [{ trigger: s.trigger as string, descriptor: s }];
            for (const { trigger, descriptor } of expansions) {
                // Accelerators are case-insensitive to the OS:
                // "Ctrl+K" and "ctrl+k" are the same claim, so
                // normalize before duplicate detection or the
                // later entry silently overwrites the earlier.
                const claimKey = trigger.toLowerCase();
                if (claimed.has(claimKey)) {
                    failed.push(trigger);
                    continue;
                }
                claimed.add(claimKey);
                let ok: boolean;
                try {
                    ok = ctx.registerGlobalShortcut(trigger, () => {
                        ctx.pushToRenderer("edex:shortcuts:trigger", descriptor);
                    });
                } catch {
                    ok = false;
                }
                if (ok) registered.push(trigger);
                else failed.push(trigger);
            }
        }
        return { registered, failed };
    });
    invoke("shortcuts", "unregisterAll", () => {
        ctx.unregisterAllGlobalShortcuts();
        return true;
    });
}

export const registerShortcuts = registerShortcutsBridge;
