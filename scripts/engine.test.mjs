// node --test scripts/*.test.mjs
// Engine acquisition must fail closed: wrong size or checksum, unsafe or corrupt zips, and incomplete
// or tampered engines are all rejected. No network access: cached zips are synthetic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { deflateRawSync, crc32 } from "node:zlib";
import { enginePin, verifyZipBytes, acquireEngineZip, unzip, engineFiles, writeEngine, checkEngineRefs } from "./engine.mjs";

/** Minimal zip writer. entries: [{ name, data?, method?, flags?, crc? }] */
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const data = Buffer.from(e.data ?? "");
    const method = e.method ?? 8;
    const comp = method === 8 ? deflateRawSync(data) : data;
    const name = Buffer.from(e.name, "utf8");
    const crc = e.crc ?? crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(e.flags ?? 0, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(e.flags ?? 0, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, comp);
    centrals.push(ch, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const pinFor = (buf, version = "9.9.9") => ({
  version,
  asset: `pdfcraft-web-${version}.zip`,
  bytes: buf.length,
  sha256: createHash("sha256").update(buf).digest("hex"),
  url: "https://invalid.example/never-fetched",
});

const tmp = () => mkdtempSync(join(tmpdir(), "engine-test-"));
const WASM = Buffer.concat([Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]), Buffer.from("payload")]);
const sri = (b) => `sha384-${createHash("sha384").update(b).digest("base64")}`;
const indexHtml = (js = "glue") =>
  `<script type="module">import init from './e.js'; await init({ module_or_path: './e_bg.wasm' });</script>` +
  `<link rel="modulepreload" href="./e.js" integrity="${sri(Buffer.from(js))}">` +
  `<link rel="preload" href="./e_bg.wasm" integrity="${sri(WASM)}" as="fetch">`;

test("the committed pin is the official upstream release and agrees with SHA256SUMS.txt", () => {
  const pin = enginePin();
  assert.match(pin.url, /^https:\/\/github\.com\/storytold\/pdfcraft\/releases\/download\/v[^/]+\/pdfcraft-web-[^/]+\.zip$/);
  assert.match(pin.sha256, /^[0-9a-f]{64}$/);
  assert.ok(pin.bytes > 0);
});

test("pin is rejected when SHA256SUMS.txt disagrees or Source is not upstream", (t) => {
  const d = tmp();
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const version = `PdfCraft version: 1.2.3 (tag v1.2.3)\nAsset: pdfcraft-web-1.2.3.zip (10 bytes)\nSHA256: ${"a".repeat(64)}\n`;
  writeFileSync(join(d, "VERSION.txt"), `${version}Source: https://github.com/storytold/pdfcraft/releases/tag/v1.2.3\n`);
  writeFileSync(join(d, "SHA256SUMS.txt"), `${"b".repeat(64)}  pdfcraft-web-1.2.3.zip\n`);
  assert.throws(() => enginePin(d), /SHA256SUMS\.txt lists/);
  writeFileSync(join(d, "SHA256SUMS.txt"), `${"a".repeat(64)}  pdfcraft-web-1.2.3.zip\n`);
  assert.equal(enginePin(d).url, "https://github.com/storytold/pdfcraft/releases/download/v1.2.3/pdfcraft-web-1.2.3.zip");
  writeFileSync(join(d, "VERSION.txt"), `${version}Source: https://github.com/someone-else/pdfcraft/releases/tag/v1.2.3\n`);
  assert.throws(() => enginePin(d), /Source must be/);
});

test("size or checksum mismatch is rejected", () => {
  const buf = zip([{ name: "pdfcraft-web-9.9.9/index.html", data: "x" }]);
  const pin = pinFor(buf);
  verifyZipBytes(buf, pin);
  assert.throws(() => verifyZipBytes(Buffer.concat([buf, Buffer.from([0])]), pin), /pinned size/);
  const flipped = Buffer.from(buf);
  flipped[0] ^= 1;
  assert.throws(() => verifyZipBytes(flipped, pin), /checksum mismatch/);
});

test("a cached zip that fails verification is an error and is kept, not replaced", async (t) => {
  const d = tmp();
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const good = zip([{ name: "pdfcraft-web-9.9.9/index.html", data: "x" }]);
  const pin = pinFor(good);
  const p = join(d, pin.asset);
  writeFileSync(p, Buffer.concat([good.subarray(0, -1), Buffer.from([good.at(-1) ^ 1])]));
  await assert.rejects(acquireEngineZip(pin, p), /failed verification/);
  assert.ok(existsSync(p));
  writeFileSync(p, good);
  assert.deepEqual(await acquireEngineZip(pin, p), good);
});

test("unzip round-trips stored and deflated entries", () => {
  const out = unzip(zip([{ name: "a/" }, { name: "a/b.txt", data: "hello", method: 0 }, { name: "a/c.bin", data: WASM }]));
  assert.deepEqual(
    out.map((e) => [e.name, e.dir, e.data.toString("hex")]),
    [
      ["a/", true, ""],
      ["a/b.txt", false, Buffer.from("hello").toString("hex")],
      ["a/c.bin", false, WASM.toString("hex")],
    ],
  );
});

test("unzip rejects unsafe names, corruption, encryption and duplicates", () => {
  for (const name of ["../evil", "/abs", "a\\b", "a/./b", "a/../b", "C:x", "a//b"]) {
    assert.throws(() => unzip(zip([{ name, data: "x" }])), /unsafe zip entry/, name);
  }
  assert.throws(() => unzip(zip([{ name: "a", data: "x", crc: 1 }])), /CRC-32 mismatch/);
  assert.throws(() => unzip(zip([{ name: "a", data: "x", flags: 1 }])), /encrypted/);
  assert.throws(() => unzip(zip([{ name: "a", data: "x" }, { name: "A", data: "y" }])), /duplicate/);
  assert.throws(() => unzip(Buffer.from("not a zip at all, definitely not")), /not a zip/);
});

test("engine entries must all live under pdfcraft-web-<version>/ and include index.html", () => {
  const pin = { version: "9.9.9" };
  assert.throws(() => engineFiles(zip([{ name: "pdfcraft-web-9.9.9/index.html", data: "x" }, { name: "other.js", data: "y" }]), pin), /outside/);
  assert.throws(() => engineFiles(zip([{ name: "pdfcraft-web-9.9.9/a.js", data: "x" }]), pin), /no pdfcraft-web-9\.9\.9\/index\.html/);
  assert.deepEqual(
    engineFiles(zip([{ name: "pdfcraft-web-9.9.9/" }, { name: "pdfcraft-web-9.9.9/index.html", data: "x" }]), pin).map((f) => f.path),
    ["index.html"],
  );
});

test("checkEngineRefs fails closed on missing, empty, non-wasm and tampered files", (t) => {
  const d = tmp();
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const files = [
    { path: "index.html", data: Buffer.from(indexHtml()) },
    { path: "e.js", data: Buffer.from("glue") },
  ];
  writeEngine(files, d);
  assert.match(checkEngineRefs(d).problems.join("\n"), /referenced file missing: \.\/e_bg\.wasm/);
  writeFileSync(join(d, "e_bg.wasm"), "");
  assert.match(checkEngineRefs(d).problems.join("\n"), /empty/);
  writeFileSync(join(d, "e_bg.wasm"), "this is not a webassembly module");
  assert.match(checkEngineRefs(d).problems.join("\n"), /not a WebAssembly module/);
  writeFileSync(join(d, "e_bg.wasm"), WASM);
  assert.deepEqual(checkEngineRefs(d).problems, []);
  writeFileSync(join(d, "e.js"), "glue//tampered");
  assert.match(checkEngineRefs(d).problems.join("\n"), /integrity mismatch for \.\/e\.js/);
});

test("checkEngineRefs rejects references that leave the engine directory", (t) => {
  const d = tmp();
  t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "index.html"), `<script src="../outside.js"></script><script src="https://cdn.example/x.js"></script>`);
  const { problems } = checkEngineRefs(d);
  assert.match(problems.join("\n"), /escapes the engine directory/);
  assert.match(problems.join("\n"), /non-local URL/);
  assert.match(problems.join("\n"), /references no \.wasm/);
});

test("writeEngine honours skip and refuses paths outside the target", (t) => {
  const d = tmp();
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const n = writeEngine(
    [
      { path: "_headers", data: Buffer.from("COOP") },
      { path: "LICENSE-MIT", data: Buffer.from("mit") },
    ],
    d,
    (p) => p === "_headers",
  );
  assert.equal(n, 1);
  assert.ok(!existsSync(join(d, "_headers")));
  assert.equal(readFileSync(join(d, "LICENSE-MIT"), "utf8"), "mit");
  assert.throws(() => writeEngine([{ path: "../x", data: Buffer.from("") }], d), /escapes/);
});
