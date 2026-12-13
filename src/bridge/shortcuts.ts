// Shortcuts namespace of the window.edex bridge: main registers
// global shortcuts and forwards triggers; shell-command shortcuts
// not in shortcuts.json need main confirmation first.
import { shellShortcutsConfirmationDetail } from "../lib/confirmPolicy.js";
import { MAX_SHORTCUTS, createShortcutsCapper } from "../lib/shortcutsPolicy.js";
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

export function registerShortcuts(ctx: BridgeContext): void {
    const { ipc, handle, readJsonFile, shortcutsFile, confirmInMain, reject, globalShortcut, signale } = ctx;
    const capShortcuts = createShortcutsCapper((message) => signale.warn(message));
    // global shortcuts: main registers them (globalShortcut) and forwards the
    // triggered shortcut descriptor to the renderer, which owns the action
    // (app shortcut dispatch or writing a shell command to the active tab).
    // Validated (§2.8): trigger is a string, type is "app" or "shell", app
    // actions are in the allowlist (TAB_X expands to TAB_1..TAB_5, replacing
    // the first "X" in the trigger, exactly as the renderer used to), shell
    // actions are arbitrary command strings main never executes. Failed
    // registrations are reported per-trigger, not fatal. The full descriptor
    // (not just action/shellCommand) is forwarded on trigger: the renderer
    // needs `type` and `linebreak` to dispatch, and the design's
    // (action, shellCommand) signature drops both — recorded as a Ruling.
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
    handle(ipc, "edex:shortcuts:registerAll", async (e, shortcuts) => {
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
        globalShortcut.unregisterAll();
        const registered: string[] = [];
        const failed: string[] = [];
        for (const s of capped) {
            if (
                !s ||
                typeof s !== "object" ||
                typeof s.trigger !== "string" ||
                s.trigger.length > 64 ||
                s.enabled === false
            )
                continue;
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
                let ok: boolean;
                try {
                    ok = globalShortcut.register(trigger, () => {
                        if (ctx.win && !ctx.win.isDestroyed())
                            ctx.win.webContents.send("edex:shortcuts:trigger", descriptor);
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
    handle(ipc, "edex:shortcuts:unregisterAll", () => {
        globalShortcut.unregisterAll();
        return true;
    });
}
