"use strict";

// Serializes main-side confirmation dialogs. Renderer script can
// trigger confirmations in a loop (writeFile/openPath/grantMount
// ...), and stacked modal dialogs are both a flooding vector and
// a click-through risk: the user dismisses one and the next is
// already under the cursor. Rules:
// - at most one dialog at a time, in request order;
// - identical title+detail requests that are already pending
//   (queued or showing) coalesce onto the same answer;
// - after a Cancel, an identical request within the cooldown
//   auto-cancels without showing a dialog, so a retry loop
//   cannot re-prompt faster than the user can read;
// - global bounds (Phase 16): at most maxPending distinct
//   requests may queue, and at most maxPerWindow dialogs may be
//   shown per rateWindowMs — varying the detail text must not
//   turn the queue into an unbounded Cancel-clicking treadmill.
//   Excess requests auto-cancel without a dialog.
// Dialog errors fail closed (treated as Cancel).

class ConfirmQueue {
    /**
     * @param {(title: string, detail: string) => Promise<boolean>} showDialog
     * @param {{ now?: () => number, cancelCooldownMs?: number, maxPending?: number, maxPerWindow?: number, rateWindowMs?: number }} [opts]
     */
    constructor(showDialog, opts = {}) {
        this.showDialog = showDialog;
        this.now = opts.now || Date.now;
        this.cancelCooldownMs = opts.cancelCooldownMs ?? 2000;
        this.maxPending = opts.maxPending ?? 8;
        this.maxPerWindow = opts.maxPerWindow ?? 20;
        this.rateWindowMs = opts.rateWindowMs ?? 60000;
        /** @type {number[]} dialog show times inside the rate window */
        this.shownAt = [];
        /** @type {Map<string, Promise<boolean>>} */
        this.pending = new Map();
        /** @type {Map<string, number>} key -> cancel time */
        this.recentCancels = new Map();
        /** @type {Promise<unknown>} */
        this.tail = Promise.resolve();
    }

    /**
     * @param {string} title
     * @param {string} detail
     * @returns {Promise<boolean>}
     */
    confirm(title, detail) {
        const key = `${title}\0${detail}`;
        const existing = this.pending.get(key);
        if (existing) return existing;
        const cancelledAt = this.recentCancels.get(key);
        if (cancelledAt !== undefined && this.now() - cancelledAt < this.cancelCooldownMs) {
            return Promise.resolve(false);
        }
        if (this.pending.size >= this.maxPending) return Promise.resolve(false);
        const windowStart = this.now() - this.rateWindowMs;
        this.shownAt = this.shownAt.filter((at) => at > windowStart);
        if (this.shownAt.length >= this.maxPerWindow) return Promise.resolve(false);
        this.shownAt.push(this.now());
        const result = this.tail.then(async () => {
            try {
                return !!(await this.showDialog(title, detail));
            } catch {
                return false;
            }
        });
        // Keep the chain alive regardless of this dialog's outcome.
        this.tail = result.then(
            () => undefined,
            () => undefined
        );
        this.pending.set(key, result);
        result.then((allowed) => {
            if (this.pending.get(key) === result) this.pending.delete(key);
            if (!allowed) {
                this.recentCancels.set(key, this.now());
                // Prune expired entries so the map stays bounded
                // by distinct prompts inside one cooldown window.
                for (const [otherKey, at] of this.recentCancels) {
                    if (this.now() - at >= this.cancelCooldownMs) this.recentCancels.delete(otherKey);
                }
            }
        });
        return result;
    }
}

module.exports = { ConfirmQueue };
