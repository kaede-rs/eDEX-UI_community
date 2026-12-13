// env / shellArgs normalization for settings: the env denylist and
// the shell-arg splitter. Policy code, not schema work (migration
// Phase 2), and kept out of settingsSchema.ts so the schema, boot
// and confirmPolicy can all import it without a cycle. Throws on
// violation; messages are part of the settings error surface.
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Loader/interpreter injection keys must never come from settings
// env: they would execute code in the shell (or Electron) at the
// next launch (Phase 11a).
const ENV_DENYLIST = new Set([
    "NODE_OPTIONS",
    "NODE_PATH",
    "ELECTRON_RUN_AS_NODE",
    "PYTHONPATH",
    "PYTHONSTARTUP",
    "PERL5LIB",
    "PERL5OPT",
    "RUBYLIB",
    "RUBYOPT",
    "BASH_ENV",
    "ENV",
    "ZDOTDIR",
    "IFS",
    // Shell/tool command hooks + PATH/HOME hijack (Phase 12a):
    // these run commands or redirect program lookup at next launch.
    "PROMPT_COMMAND",
    "GIT_SSH_COMMAND",
    "GIT_SSH",
    "GIT_ASKPASS",
    "SSH_ASKPASS",
    "LESSOPEN",
    "MANPAGER",
    "PAGER",
    "PATH",
    "HOME",
    // Indirect command/config injection (Phase 16): git config
    // can set core.sshCommand/core.pager, editor/browser/pager
    // hooks run on common commands, shell option files and
    // history/inputrc redirect shell behaviour, CA cert overrides
    // weaken TLS verification for child processes.
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_SYSTEM",
    "GIT_CONFIG_COUNT",
    "EDITOR",
    "VISUAL",
    "BROWSER",
    "GIT_PAGER",
    "SHELLOPTS",
    "BASHOPTS",
    "INPUTRC",
    "HISTFILE",
    "NODE_EXTRA_CA_CERTS",
    "SSL_CERT_FILE",
]);

function isDeniedEnvKey(key: string): boolean {
    // Case-insensitive: Windows env names are, and a lowercase
    // "path" is never a legitimate distinct variable to set here.
    const upper = key.toUpperCase();
    return (
        ENV_DENYLIST.has(upper) ||
        upper.startsWith("LD_") ||
        upper.startsWith("DYLD_") ||
        upper.startsWith("_DYLD_") ||
        // GIT_CONFIG_KEY_<n>/GIT_CONFIG_VALUE_<n> pairs inject
        // arbitrary git config (incl. core.sshCommand).
        upper.startsWith("GIT_CONFIG_KEY_") ||
        upper.startsWith("GIT_CONFIG_VALUE_")
    );
}

function validateEnvObject(env: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(env)) {
        if (!ENV_KEY_PATTERN.test(key)) {
            throw new Error(`settings.env key is not a valid environment variable name: ${key}`);
        }
        if (isDeniedEnvKey(key)) {
            throw new Error(`settings.env key is not allowed (loader/interpreter injection): ${key}`);
        }
        if (typeof value !== "string" || value.length > 8192) {
            throw new Error(`settings.env.${key} must be a string of at most 8192 characters`);
        }
    }
    if (Object.keys(env).length > 128) throw new Error("settings.env has too many entries");
}

export function normalizeEnv(env: unknown): Record<string, string> {
    if (env === undefined || env === null) return {};
    if (typeof env === "string") {
        const trimmed = env.trim();
        if (trimmed === "") return {};
        let parsed: unknown;
        try {
            parsed = JSON.parse(trimmed);
        } catch {
            throw new Error('settings.env string must be empty or a JSON object like {"FOO":"bar"}');
        }
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
            throw new Error("settings.env must be an object of string→string");
        }
        validateEnvObject(parsed as Record<string, unknown>);
        return parsed as Record<string, string>;
    }
    if (typeof env === "object" && !Array.isArray(env)) {
        validateEnvObject(env as Record<string, unknown>);
        return { ...(env as Record<string, string>) };
    }
    throw new Error("settings.env must be a string or an object of string→string");
}

// Split an editor shellArgs string into argv, honouring single/double
// quotes and backslash escapes. Not a full shell parser — it only has
// to cover flag lists like: --login -c "echo hi".
function splitShellArgs(text: string): string[] {
    const args: string[] = [];
    let current = "";
    let quote: string | null = null;
    let escaped = false;
    let hasCurrent = false;
    for (const ch of text) {
        if (escaped) {
            current += ch;
            escaped = false;
            hasCurrent = true;
        } else if (ch === "\\" && quote !== "'") {
            escaped = true;
            hasCurrent = true;
        } else if (quote !== null) {
            if (ch === quote) quote = null;
            else current += ch;
            hasCurrent = true;
        } else if (ch === "'" || ch === '"') {
            quote = ch;
            hasCurrent = true;
        } else if (/\s/.test(ch)) {
            if (hasCurrent) {
                args.push(current);
                current = "";
                hasCurrent = false;
            }
        } else {
            current += ch;
            hasCurrent = true;
        }
    }
    if (escaped) current += "\\";
    if (quote !== null) throw new Error("settings.shellArgs has an unterminated quote");
    if (hasCurrent) args.push(current);
    return args;
}

export function normalizeShellArgs(shellArgs: unknown): string[] {
    if (shellArgs === undefined || shellArgs === null) return [];
    let args: unknown[];
    if (typeof shellArgs === "string") {
        if (shellArgs.length > 4096) throw new Error("settings.shellArgs is too long");
        args = splitShellArgs(shellArgs);
    } else if (Array.isArray(shellArgs)) {
        args = shellArgs;
    } else {
        throw new Error("settings.shellArgs must be a string or an array of strings");
    }
    if (args.length > 64) throw new Error("settings.shellArgs has too many arguments");
    for (const arg of args) {
        if (typeof arg !== "string" || arg.length > 4096 || arg.includes("\0")) {
            throw new Error("settings.shellArgs entries must be strings of at most 4096 characters");
        }
    }
    return [...(args as string[])];
}
