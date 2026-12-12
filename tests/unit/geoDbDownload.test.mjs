import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { ensureGeoDb, extractFileFromTarGz, sha384Hex } = require("../../src/lib/geoDbDownload.js");

// The geo DB download used to be geolite2-redist (got/tar/rimraf/glob);
// the builtin replacement must keep the checksum contract: only a
// sha384-verified database ever replaces the cached copy.

function tarEntry(name, data, type = "0") {
    const header = Buffer.alloc(512);
    header.write(name, 0, 100, "utf8");
    header.write(data.length.toString(8).padStart(11, "0") + "\0", 124, 12, "ascii");
    header.write(type, 156, 1, "ascii");
    header.write("ustar\0", 257, 6, "ascii");
    const padded = Buffer.alloc(Math.ceil(data.length / 512) * 512);
    data.copy(padded);
    return Buffer.concat([header, padded]);
}

function tarGz(entries) {
    return zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));
}

const DB_BYTES = Buffer.from("fake-mmdb-contents".repeat(100));

function fakeFetch({ checksum, tarball, failChecksum = false }) {
    const calls = [];
    const fetchImpl = async (url) => {
        calls.push(url);
        if (url.endsWith(".sha384")) {
            if (failChecksum) throw new Error("network down");
            return { ok: true, status: 200, text: async () => checksum + "\n" };
        }
        return { ok: true, status: 200, arrayBuffer: async () => tarball };
    };
    return { fetchImpl, calls };
}

test("extractFileFromTarGz: finds entry by basename, skips others, rejects missing", () => {
    const archive = tarGz([
        tarEntry("GeoLite2-City_20260101/LICENSE.txt", Buffer.from("license")),
        tarEntry("GeoLite2-City_20260101/GeoLite2-City.mmdb", DB_BYTES),
    ]);
    assert.deepEqual(extractFileFromTarGz(archive, "GeoLite2-City.mmdb"), DB_BYTES);
    assert.throws(() => extractFileFromTarGz(archive, "GeoLite2-Country.mmdb"), /no GeoLite2-Country/);
});

test("extractFileFromTarGz: pax path override and GNU long name", () => {
    const paxData = Buffer.from(`30 path=deep/dir/GeoLite2-City.mmdb\n`);
    const pax = tarGz([tarEntry("pax-header", paxData, "x"), tarEntry("ignored.mmdb", DB_BYTES)]);
    assert.deepEqual(extractFileFromTarGz(pax, "GeoLite2-City.mmdb"), DB_BYTES);

    const longName = Buffer.from("a/very/long/path/GeoLite2-City.mmdb\0");
    const gnu = tarGz([tarEntry("././@LongLink", longName, "L"), tarEntry("truncated.mmdb", DB_BYTES)]);
    assert.deepEqual(extractFileFromTarGz(gnu, "GeoLite2-City.mmdb"), DB_BYTES);
});

test("ensureGeoDb: downloads, verifies sha384, writes cache file", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edex-geo-"));
    const tarball = tarGz([tarEntry("GeoLite2-City/GeoLite2-City.mmdb", DB_BYTES)]);
    const { fetchImpl } = fakeFetch({ checksum: sha384Hex(DB_BYTES), tarball });
    const dbPath = await ensureGeoDb(dir, { fetchImpl });
    assert.equal(dbPath, path.join(dir, "GeoLite2-City.mmdb"));
    assert.deepEqual(fs.readFileSync(dbPath), DB_BYTES);
});

test("ensureGeoDb: up-to-date cache skips the tarball download", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edex-geo-"));
    fs.writeFileSync(path.join(dir, "GeoLite2-City.mmdb"), DB_BYTES);
    const { fetchImpl, calls } = fakeFetch({ checksum: sha384Hex(DB_BYTES), tarball: Buffer.alloc(0) });
    await ensureGeoDb(dir, { fetchImpl });
    assert.equal(calls.length, 1);
    assert.ok(calls[0].endsWith(".sha384"));
});

test("ensureGeoDb: checksum mismatch never replaces the cached copy", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edex-geo-"));
    fs.writeFileSync(path.join(dir, "GeoLite2-City.mmdb"), DB_BYTES);
    const other = Buffer.from("different-db");
    const tarball = tarGz([tarEntry("GeoLite2-City.mmdb", other)]);
    // Mirror claims the new DB hashes to something it does not.
    const { fetchImpl } = fakeFetch({ checksum: sha384Hex(Buffer.from("not-the-db")), tarball });
    await assert.rejects(() => ensureGeoDb(dir, { fetchImpl }), /checksum mismatch/);
    assert.deepEqual(fs.readFileSync(path.join(dir, "GeoLite2-City.mmdb")), DB_BYTES);
});

test("ensureGeoDb: offline keeps cached DB, errors without one", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edex-geo-"));
    const { fetchImpl } = fakeFetch({ checksum: "", tarball: Buffer.alloc(0), failChecksum: true });
    await assert.rejects(() => ensureGeoDb(dir, { fetchImpl }), /network down/);
    fs.writeFileSync(path.join(dir, "GeoLite2-City.mmdb"), DB_BYTES);
    const dbPath = await ensureGeoDb(dir, { fetchImpl });
    assert.deepEqual(fs.readFileSync(dbPath), DB_BYTES);
});
