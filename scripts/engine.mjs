// PdfCraft engine acquisition. The engine is never committed: the build downloads the official
// release zip, verifies its size and SHA-256 against the pin recorded in vendor/pdfcraft/VERSION.txt
// (cross-checked with the release's SHA256SUMS.txt), and extracts it with a strict zip reader.
//
// CLI: node scripts/engine.mjs
//   Acquires and verifies the zip, then extracts the engine for the dev server into the gitignored
//   vendor/pdfcraft/web/pdfcraft-web-<version>/ (replacing whatever is there).
import { readFileSync, writeFileSync, renameSync, rmSync, mkdirSync, existsSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { inflateRawSync, crc32 } from "node:zlib";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, rel, fail } from "./lib.mjs";

/** The only upstream the pin may point at. */
export const UPSTREAM = "storytold/pdfcraft";
const VENDOR = join(ROOT, "vendor", "pdfcraft");

/** Reads the pin from VERSION.txt and requires SHA256SUMS.txt to agree. */
export function enginePin(vendorDir = VENDOR) {
  const text = readFileSync(join(vendorDir, "VERSION.txt"), "utf8");
  const field = (re, what) => {
    const m = re.exec(text);
    if (!m) throw new Error(`vendor/pdfcraft/VERSION.txt: missing or malformed ${what}`);
    return m;
  };
  const version = field(/^PdfCraft version:\s*([0-9]+\.[0-9]+\.[0-9]+[0-9A-Za-z.+-]*)/m, "'PdfCraft version:' line")[1];
  const source = field(/^Source:\s*(\S+)\s*$/m, "'Source:' line")[1];
  const [, asset, bytes] = field(/^Asset:\s*(\S+)\s+\((\d+) bytes\)\s*$/m, "'Asset: <name> (<n> bytes)' line");
  const sha256 = field(/^SHA256:\s*([0-9a-f]{64})\s*$/m, "'SHA256:' line")[1];
  const tagUrl = `https://github.com/${UPSTREAM}/releases/tag/v${version}`;
  if (source !== tagUrl) throw new Error(`VERSION.txt Source must be ${tagUrl}, got ${source}`);
  if (asset !== `pdfcraft-web-${version}.zip`) throw new Error(`VERSION.txt Asset must be pdfcraft-web-${version}.zip, got ${asset}`);
  const sums = readFileSync(join(vendorDir, "SHA256SUMS.txt"), "utf8");
  const listed = sums.split(/\r?\n/).map((l) => /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(l.trim())).find((m) => m?.[2] === asset)?.[1];
  if (listed !== sha256) throw new Error(`SHA256SUMS.txt ${listed ? `lists ${listed}` : "does not list"} ${asset}; VERSION.txt pins ${sha256}`);
  return {
    version,
    asset,
    bytes: Number(bytes),
    sha256,
    url: `https://github.com/${UPSTREAM}/releases/download/v${version}/${asset}`,
  };
}

export const defaultZipPath = (pin) => join(VENDOR, pin.asset);

/** Throws unless buf is exactly the pinned release asset. */
export function verifyZipBytes(buf, pin) {
  if (buf.length !== pin.bytes) throw new Error(`${pin.asset} is ${buf.length} bytes, pinned size is ${pin.bytes}`);
  const got = createHash("sha256").update(buf).digest("hex");
  if (got !== pin.sha256) throw new Error(`${pin.asset} SHA-256 checksum mismatch: got ${got}, pinned ${pin.sha256}`);
}

/**
 * Returns the verified release zip. Uses the cached copy at zipPath if present (a cached copy that
 * fails verification is an error, never silently replaced); otherwise downloads it, verifies it in
 * memory, and only then writes the cache atomically.
 */
export async function acquireEngineZip(pin = enginePin(), zipPath = defaultZipPath(pin)) {
  if (existsSync(zipPath)) {
    const buf = readFileSync(zipPath);
    try {
      verifyZipBytes(buf, pin);
    } catch (e) {
      throw new Error(`cached ${rel(zipPath)} failed verification (${e.message}). Delete it and rebuild to download it again.`);
    }
    return buf;
  }
  console.log(`downloading ${pin.url}`);
  const res = await fetch(pin.url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`download failed: HTTP ${res.status} for ${pin.url}`);
  const declared = res.headers.get("content-length");
  if (declared !== null && Number(declared) !== pin.bytes) throw new Error(`server declares ${declared} bytes, pinned size is ${pin.bytes}`);
  const chunks = [];
  let n = 0;
  for await (const chunk of res.body) {
    n += chunk.length;
    if (n > pin.bytes) throw new Error(`download exceeds pinned size ${pin.bytes}; aborting`);
    chunks.push(chunk);
  }
  const buf = Buffer.concat(chunks, n);
  verifyZipBytes(buf, pin);
  mkdirSync(dirname(zipPath), { recursive: true });
  const part = `${zipPath}.part`;
  writeFileSync(part, buf);
  renameSync(part, zipPath);
  console.log(`verified ${pin.asset} (${pin.bytes} bytes, sha256 ${pin.sha256})`);
  return buf;
}

/** Safe relative entry name: forward slashes, no absolute/drive/backslash, no empty, "." or ".." segment. */
function checkEntryName(name) {
  const body = name.endsWith("/") ? name.slice(0, -1) : name;
  if (!body || name.startsWith("/") || /[\\:\0]/.test(name) || body.split("/").some((s) => s === "" || s === "." || s === "..")) {
    throw new Error(`unsafe zip entry name: ${JSON.stringify(name)}`);
  }
}

/**
 * Strict reader for the subset of ZIP that release assets use: no ZIP64, no encryption,
 * stored or deflate only. Every entry's size and CRC-32 are checked. Returns [{ name, dir, data }].
 */
export function unzip(buf) {
  const u16 = (o) => buf.readUInt16LE(o);
  const u32 = (o) => buf.readUInt32LE(o);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (u32(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip archive (no end-of-central-directory record)");
  const count = u16(eocd + 10);
  const cdSize = u32(eocd + 12);
  const cdOff = u32(eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) throw new Error("ZIP64 archives are not supported");
  if (cdOff + cdSize > eocd) throw new Error("corrupt zip: central directory out of range");
  const out = [];
  const seen = new Set();
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (p + 46 > eocd || u32(p) !== 0x02014b50) throw new Error("corrupt zip: bad central directory entry");
    const flags = u16(p + 8);
    const method = u16(p + 10);
    const crc = u32(p + 16);
    const csize = u32(p + 20);
    const usize = u32(p + 24);
    const nlen = u16(p + 28);
    const elen = u16(p + 30);
    const clen = u16(p + 32);
    const lho = u32(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nlen);
    p += 46 + nlen + elen + clen;
    checkEntryName(name);
    const key = name.toLowerCase();
    if (seen.has(key)) throw new Error(`duplicate zip entry: ${name}`);
    seen.add(key);
    if (flags & 0x41) throw new Error(`encrypted zip entry: ${name}`);
    if (csize === 0xffffffff || usize === 0xffffffff || lho === 0xffffffff) throw new Error("ZIP64 archives are not supported");
    if (lho + 30 > cdOff || u32(lho) !== 0x04034b50) throw new Error(`corrupt zip: bad local header for ${name}`);
    const start = lho + 30 + u16(lho + 26) + u16(lho + 28);
    if (start + csize > cdOff) throw new Error(`corrupt zip: data out of range for ${name}`);
    const raw = buf.subarray(start, start + csize);
    const dir = name.endsWith("/");
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = inflateRawSync(raw, { maxOutputLength: Math.max(usize, 1) });
    else throw new Error(`unsupported compression method ${method} for ${name}`);
    if (data.length !== usize) throw new Error(`size mismatch for ${name}: ${data.length} != ${usize}`);
    if (crc32(data) !== crc) throw new Error(`CRC-32 mismatch for ${name}`);
    if (dir && usize !== 0) throw new Error(`directory entry with data: ${name}`);
    out.push({ name, dir, data });
  }
  return out;
}

/** Files of the engine, relative to its top folder pdfcraft-web-<version>/. Every entry must live under it. */
export function engineFiles(buf, pin) {
  const prefix = `pdfcraft-web-${pin.version}/`;
  const files = [];
  for (const e of unzip(buf)) {
    if (!e.name.startsWith(prefix)) throw new Error(`zip entry outside ${prefix}: ${e.name}`);
    if (!e.dir) files.push({ path: e.name.slice(prefix.length), data: e.data });
  }
  if (!files.some((f) => f.path === "index.html")) throw new Error(`zip has no ${prefix}index.html`);
  return files;
}

/** Writes engine files into targetDir, skipping paths for which skip(path) is true. Returns the count written. */
export function writeEngine(files, targetDir, skip = () => false) {
  const root = resolve(targetDir);
  let n = 0;
  for (const f of files) {
    if (skip(f.path)) continue;
    const dest = resolve(root, f.path);
    if (!dest.startsWith(root + sep)) throw new Error(`engine path escapes target: ${f.path}`);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, f.data);
    n++;
  }
  return n;
}

/**
 * Fail-closed check of an extracted engine: every local file its index.html references must exist
 * inside the engine directory, be non-empty and match its SRI hash when given; a wasm must start with
 * the \0asm magic. Returns { problems, refs, wasmRefs }.
 */
export function checkEngineRefs(engineDir) {
  const root = resolve(engineDir);
  const indexPath = join(root, "index.html");
  if (!existsSync(indexPath)) return { problems: ["engine index.html missing"], refs: new Map(), wasmRefs: [] };
  const html = readFileSync(indexPath, "utf8");
  const refs = new Map(); // relative path -> integrity (or undefined)
  for (const m of html.matchAll(/<(?:link|script)\b[^>]*>/gi)) {
    const tag = m[0];
    const href = /\b(?:href|src)="([^"]+)"/i.exec(tag)?.[1];
    if (href) refs.set(href, /\bintegrity="([^"]+)"/i.exec(tag)?.[1]);
  }
  for (const m of html.matchAll(/(?:from|module_or_path:|content=)\s*['"](\.\/[^'"]+)['"]/g)) if (!refs.has(m[1])) refs.set(m[1], undefined);
  const wasmRefs = [...refs.keys()].filter((r) => /\.wasm($|\?)/.test(r));
  const problems = [];
  if (wasmRefs.length === 0) problems.push("engine index.html references no .wasm; refusing an unrecognised engine layout");
  for (const [ref, integrity] of refs) {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(ref)) {
      problems.push(`engine references non-local URL ${ref}`);
      continue;
    }
    const p = resolve(root, ref.split(/[?#]/)[0]);
    if (p !== root && !p.startsWith(root + sep)) {
      problems.push(`engine reference ${ref} escapes the engine directory`);
      continue;
    }
    if (!existsSync(p) || !statSync(p).isFile()) {
      problems.push(`referenced file missing: ${ref}`);
      continue;
    }
    const buf = readFileSync(p);
    if (buf.length === 0) problems.push(`referenced file is empty: ${ref}`);
    if (/\.wasm$/.test(p) && !(buf.length > 8 && buf[0] === 0 && buf[1] === 0x61 && buf[2] === 0x73 && buf[3] === 0x6d)) problems.push(`not a WebAssembly module: ${ref}`);
    const sri = integrity && /^(sha256|sha384|sha512)-(.+)$/.exec(integrity);
    if (sri && createHash(sri[1]).update(buf).digest("base64") !== sri[2]) problems.push(`integrity mismatch for ${ref}`);
  }
  return { problems, refs, wasmRefs };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const pin = enginePin();
    const files = engineFiles(await acquireEngineZip(pin), pin);
    const target = join(VENDOR, "web", `pdfcraft-web-${pin.version}`);
    rmSync(target, { recursive: true, force: true });
    const n = writeEngine(files, target);
    const { problems } = checkEngineRefs(target);
    if (problems.length) fail(problems);
    console.log(`OK: extracted ${n} engine files to ${rel(target)}/ for the dev server`);
  } catch (e) {
    fail(e.message);
  }
}
