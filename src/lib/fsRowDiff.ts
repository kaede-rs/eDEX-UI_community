// Filesystem row diff plan (Phase 12b). render() used to rebuild
// the whole listing via innerHTML on any change and re-run the
// sequential reveal animation (30ms + folder sound per entry —
// a 500-file directory took ~15s to finish appearing). The plan
// keys rows by identity so unchanged rows keep their DOM element
// (and scroll position), only new/changed rows animate, and
// vanished rows are removed.

export interface FsRow {
    key: string;
    html: string;
}

export interface RowDiffPlan {
    create: string[];
    changed: string[];
    reuse: string[];
    remove: string[];
}

/**
 * @param previous key -> row HTML signature
 * @param next rows in display order
 */
export function planRowDiff(previous: Map<string, string>, next: ReadonlyArray<FsRow>): RowDiffPlan {
    const create: string[] = [];
    const changed: string[] = [];
    const reuse: string[] = [];
    const nextKeys = new Set<string>();
    for (const row of next) {
        nextKeys.add(row.key);
        const prevHtml = previous.get(row.key);
        if (prevHtml === undefined) create.push(row.key);
        else if (prevHtml !== row.html) changed.push(row.key);
        else reuse.push(row.key);
    }
    const remove = [...previous.keys()].filter((key) => !nextKeys.has(key));
    return { create, changed, reuse, remove };
}

// Compat shim: classic-script renderer reads this off window until
// the renderer wiring phase switches it to module imports.
interface FsRowDiffWindow {
    planRowDiff: typeof planRowDiff;
}
if (typeof window !== "undefined") {
    const w = window as unknown as FsRowDiffWindow;
    w.planRowDiff = planRowDiff;
}
