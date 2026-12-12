// Pure update-check version comparison (latest/dev/available).
/** @param {string} current @param {string} tag @returns {string} */
function compareUpdateStatus(current, tag) {
    const latest = String(tag).slice(1);
    if (latest === current) return "latest";
    if (Number(latest.replace(/\./g, "")) < Number(String(current).replace("-pre", "").replace(/\./g, ""))) {
        return "dev";
    }
    return "available";
}

module.exports = { compareUpdateStatus };
