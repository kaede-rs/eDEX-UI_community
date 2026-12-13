// Shortcut list policy shared by boot (default file) and the
// bridge (registration cap). The cap is an abuse bound, not a
// product limit: a user's shortcuts.json may legitimately hold
// hundreds of custom entries, so it sits far above the default
// set while still bounding IPC payload and registration work.
export const MAX_SHORTCUTS = 1024;

// An over-cap list is truncated to the first MAX_SHORTCUTS
// entries, never rejected: the user's shortcuts.json may
// legitimately exceed the cap, and dropping the excess must
// not block boot or registration. The warning latches because
// registration repeats on every window focus.
export function createShortcutsCapper(warn: (message: string) => void): <T>(shortcuts: readonly T[]) => T[] {
    let warned = false;
    return (shortcuts) => {
        if (shortcuts.length <= MAX_SHORTCUTS) return [...shortcuts];
        if (!warned) {
            warned = true;
            warn(`Too many shortcuts (${shortcuts.length}); only the first ${MAX_SHORTCUTS} entries are used.`);
        }
        return shortcuts.slice(0, MAX_SHORTCUTS);
    };
}

export interface Shortcut {
    type: "app" | "shell";
    trigger: string;
    action: string;
    linebreak?: boolean;
    enabled: boolean;
}

export const DEFAULT_SHORTCUTS: Shortcut[] = [
    { type: "app", trigger: "Ctrl+Shift+C", action: "COPY", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+V", action: "PASTE", enabled: true },
    { type: "app", trigger: "Ctrl+Tab", action: "NEXT_TAB", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+Tab", action: "PREVIOUS_TAB", enabled: true },
    { type: "app", trigger: "Ctrl+X", action: "TAB_X", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+S", action: "SETTINGS", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+K", action: "SHORTCUTS", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+F", action: "FUZZY_SEARCH", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+L", action: "FS_LIST_VIEW", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+H", action: "FS_DOTFILES", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+P", action: "KB_PASSMODE", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+I", action: "DEV_DEBUG", enabled: false },
    { type: "app", trigger: "Ctrl+Shift+F5", action: "DEV_RELOAD", enabled: true },
    { type: "shell", trigger: "Ctrl+Shift+Alt+Space", action: "neofetch", linebreak: true, enabled: false },
];
