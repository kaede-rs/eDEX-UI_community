// Log namespace of the window.edex bridge: renderer log lines,
// type-allowlisted and truncated.

function registerLog(ctx) {
    const { ipc, on, signale } = ctx;
    // log
    // Unknown type → signale.warn + drop; content truncated to 4096 chars (§2.4).
    const LOG_TYPES = [
        "fatal",
        "error",
        "warn",
        "info",
        "debug",
        "note",
        "success",
        "pending",
        "watch",
        "complete",
        "start",
        "time",
        "timeEnd",
    ];
    on(ipc, "edex:log:log", (e, type, content) => {
        if (typeof type !== "string" || !LOG_TYPES.includes(type)) {
            signale.warn(`Bridge validation: unknown log type: ${String(type)}`);
            return;
        }
        signale[type](String(content).slice(0, 4096));
    });
}

module.exports = { registerLog };
