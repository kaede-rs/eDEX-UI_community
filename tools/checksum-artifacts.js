// Write dist/SHA256SUMS for release artifacts (Phase 11a) so
// downloads can be verified even though builds are unsigned.
// Run with Bun: `bun tools/checksum-artifacts.js`.
import path from "node:path";

const distDir = path.join(import.meta.dirname, "..", "dist");
const artifacts = [];
for await (const name of new Bun.Glob("*.{AppImage,dmg,exe,deb,rpm,zip,tar.gz}").scan({ cwd: distDir })) {
    artifacts.push(name);
}
artifacts.sort();
if (artifacts.length === 0) {
    console.error("No artifacts found in dist/");
    process.exit(1);
}
const lines = [];
for (const name of artifacts) {
    // Streamed: AppImages are ~100MB, do not load one into memory.
    const hasher = new Bun.CryptoHasher("sha256");
    for await (const chunk of Bun.file(path.join(distDir, name)).stream()) {
        hasher.update(chunk);
    }
    lines.push(`${hasher.digest("hex")}  ${name}`);
}
await Bun.write(path.join(distDir, "SHA256SUMS"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
