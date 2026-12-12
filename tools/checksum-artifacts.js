// Write dist/SHA256SUMS for release artifacts (Phase 11a) so
// downloads can be verified even though builds are unsigned.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const distDir = path.join(__dirname, "..", "dist");
const artifacts = fs
    .readdirSync(distDir)
    .filter((name) => /\.(AppImage|dmg|exe|deb|rpm|zip|tar\.gz)$/.test(name))
    .sort();
if (artifacts.length === 0) {
    console.error("No artifacts found in dist/");
    process.exit(1);
}
const lines = artifacts.map((name) => {
    const hash = crypto
        .createHash("sha256")
        .update(fs.readFileSync(path.join(distDir, name)))
        .digest("hex");
    return `${hash}  ${name}`;
});
fs.writeFileSync(path.join(distDir, "SHA256SUMS"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
