// Pure update-check version comparison (latest/dev/available).
export type UpdateStatus = "latest" | "dev" | "available";

export function compareUpdateStatus(current: string, tag: string): UpdateStatus {
    const latest = String(tag).slice(1);
    if (latest === current) return "latest";
    if (Number(latest.replace(/\./g, "")) < Number(String(current).replace("-pre", "").replace(/\./g, ""))) {
        return "dev";
    }
    return "available";
}
