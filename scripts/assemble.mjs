// Assembles the single-origin deploy output in dist/:
//   /tab.html /config.html /auth-start.html /auth-end.html   (Pages serves /tab, /config, ...)
//   /assets/*                                                 hashed Vite assets
//   /pdfcraft/<version>/*                                     vendored PdfCraft engine
//   /_headers /_redirects                                     from public/
import { cpSync, mkdirSync, rmSync, renameSync, existsSync, readdirSync, statSync, copyFileSync, readFileSync } from "node:fs";
import { join, basename, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { ROOT, DIST, pdfcraftVersion, rel, walk, fail } from "./lib.mjs";

const version = pdfcraftVersion();
const webDist = join(ROOT, "web", "dist");
const pages = ["tab", "config", "auth-start", "auth-end"];

if (!existsSync(webDist)) fail("web/dist is missing. Run pnpm build:web first.");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

// 1. Web shell
cpSync(webDist, DIST, { recursive: true });
for (const p of pages) {
  const flat = join(DIST, `${p}.html`);
  const nested = join(DIST, p, "index.html");
  if (existsSync(flat)) continue;
  if (existsSync(nested)) {
    renameSync(nested, flat);
    if (readdirSync(join(DIST, p)).length === 0) rmSync(join(DIST, p), { recursive: true });
  } else fail(`web build did not produce ${p}.html`);
}
if (!existsSync(join(DIST, "assets"))) fail("web build did not produce assets/");

// 2. public/ (_headers, _redirects)
for (const f of readdirSync(join(ROOT, "public"))) {
  const src = join(ROOT, "public", f);
  if (statSync(src).isFile()) copyFileSync(src, join(DIST, f));
  else cpSync(src, join(DIST, f), { recursive: true });
}

// 3. Engine, from the size-optimised build if present, else the pristine release.
const candidates = [
  join(ROOT, "vendor", "pdfcraft", "build"),
  join(ROOT, "vendor", "pdfcraft", "web", `pdfcraft-web-${version}`),
];
const engine = candidates.find((d) => existsSync(join(d, "index.html")));
if (!engine) fail(`no PdfCraft engine found; looked in ${candidates.map(rel).join(", ")}`);

// Upstream header/server files must never ship (they set COOP); docs are not runtime files.
const EXCLUDE = new Set(["_headers", ".htaccess", "hosting.md", "readme.md"]);
const target = join(DIST, "pdfcraft", version);
cpSync(engine, target, {
  recursive: true,
  filter: (src) => {
    const n = basename(src).toLowerCase();
    if (n.endsWith(".zip")) return false;
    return !EXCLUDE.has(n);
  },
});

const files = walk(DIST);
console.log(`assembled ${rel(DIST)}/ from engine ${rel(engine)}: ${files.length} files`);

// 4. Fail closed: every local file the engine's index.html references must exist in dist,
//    stay inside the engine directory, be non-empty, and (where an integrity hash is given) match it.
//    A wasm must start with the \0asm magic. Missing files (for example the gitignored pristine
//    wasm on a clean checkout) stop the build; nothing is faked or substituted.
const html = readFileSync(join(target, "index.html"), "utf8");
const refs = new Map(); // relative path -> integrity (or undefined)
for (const m of html.matchAll(/<(?:link|script)\b[^>]*>/gi)) {
  const tag = m[0];
  const href = /\b(?:href|src)="([^"]+)"/i.exec(tag)?.[1];
  if (href) refs.set(href, /\bintegrity="([^"]+)"/i.exec(tag)?.[1]);
}
for (const m of html.matchAll(/(?:from|module_or_path:|content=)\s*['"](\.\/[^'"]+)['"]/g)) if (!refs.has(m[1])) refs.set(m[1], undefined);
const wasmRefs = [...refs.keys()].filter((r) => /\.wasm($|\?)/.test(r));
if (wasmRefs.length === 0) fail("engine index.html references no .wasm; refusing to deploy an unrecognised engine layout");

const root = resolve(target);
const problems = [];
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
    problems.push(`referenced file missing from dist: ${ref}`);
    continue;
  }
  const buf = readFileSync(p);
  if (buf.length === 0) problems.push(`referenced file is empty: ${ref}`);
  if (/\.wasm$/.test(p) && !(buf.length > 8 && buf[0] === 0 && buf[1] === 0x61 && buf[2] === 0x73 && buf[3] === 0x6d)) problems.push(`not a WebAssembly module: ${ref}`);
  const sri = integrity && /^(sha256|sha384|sha512)-(.+)$/.exec(integrity);
  if (sri && createHash(sri[1]).update(buf).digest("base64") !== sri[2]) problems.push(`integrity mismatch for ${ref}`);
}
if (problems.length) {
  fail([...problems, "The engine is incomplete. See docs/toolchain.md, section 'Engine acquisition'. Do not deploy."]);
}
console.log(`engine check OK: ${refs.size} referenced files present (${wasmRefs.join(", ")})`);
