// valibot boundary schema for shortcut entries (shortcuts.json /
// bridge registerAll). Element validation only: the skip/failed
// sorting stays with the caller, mirroring bridge/shortcuts.js —
// entries with a missing/oversized trigger or enabled === false are
// skipped silently there before this schema ever runs, and a schema
// failure here is what lands an entry in the failed list.
//
// Entries are loose objects on purpose: unknown keys (linebreak,
// enabled, anything a user's shortcuts.json carries) pass through
// untouched, because the full descriptor is forwarded to the
// renderer on trigger. enabled/linebreak are not type-checked,
// matching registerAll (only enabled === false matters, and that
// check is the caller's skip rule).
import * as v from "valibot";
import { MAX_SHORTCUTS } from "./shortcutsPolicy.js";

// App actions registerAll accepts; TAB_X expands to TAB_1..TAB_5 in
// the caller, so it is valid input but never a registered action.
export const APP_SHORTCUT_ACTIONS = [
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
] as const;

const triggerSchema = v.pipe(
    v.string("shortcut trigger must be a string"),
    v.maxLength(64, "shortcut trigger must be at most 64 characters")
);

export const appShortcutSchema = v.looseObject({
    type: v.literal("app"),
    trigger: triggerSchema,
    action: v.picklist([...APP_SHORTCUT_ACTIONS, "TAB_X"], "shortcut action is not an allowed app action"),
});

export const shellShortcutSchema = v.looseObject({
    type: v.literal("shell"),
    trigger: triggerSchema,
    // Shell actions are arbitrary command strings main never
    // executes; only the length is bounded.
    action: v.pipe(
        v.string("shell shortcut action must be a string"),
        v.maxLength(4096, "shortcut action must be at most 4096 characters")
    ),
});

export const shortcutSchema = v.variant(
    "type",
    [appShortcutSchema, shellShortcutSchema],
    'shortcut type must be "app" or "shell"'
);

export type ShortcutEntry = v.InferOutput<typeof shortcutSchema>;

export function safeParseShortcut(input: unknown) {
    return v.safeParse(shortcutSchema, input);
}

// The shortcuts cap as a schema. The bridge truncates over-cap
// lists to MAX_SHORTCUTS (warn once) rather than rejecting, so
// this only pins the cap value. Elements stay unknown here: one
// bad entry must fail individually, not reject the whole array.
const shortcutsMessage = `shortcuts must be an array of at most ${MAX_SHORTCUTS} entries`;
export const shortcutsSchema = v.pipe(
    v.array(v.unknown(), shortcutsMessage),
    v.maxLength(MAX_SHORTCUTS, shortcutsMessage)
);

export function safeParseShortcuts(input: unknown) {
    return v.safeParse(shortcutsSchema, input);
}
