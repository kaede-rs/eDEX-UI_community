// Pure version comparison for the update check, moved verbatim from
// classes/updateChecker.class.js (renderer) into main (§2.11) so it is
// unit-testable. The renderer only renders the Modal from the status.
//
// - "latest": the release tag (without the leading "v") equals current.
// - "dev": the release tag is numerically older than current (an
//   unreleased, development version).
// - "available": anything else — a newer release exists.
// The numeric comparison strips "." and compares as a number, exactly as
// the original; current also has "-pre" stripped.
function compareUpdateStatus(current, tag) {
    const latest = String(tag).slice(1);
    if (latest === current) return "latest";
    if (Number(latest.replace(/\./g, "")) < Number(String(current).replace("-pre", "").replace(/\./g, ""))) {
        return "dev";
    }
    return "available";
}

module.exports = { compareUpdateStatus };
