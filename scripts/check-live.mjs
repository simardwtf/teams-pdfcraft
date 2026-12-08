// Post-deploy check of the live GitHub Pages site. Usage: node scripts/check-live.mjs [siteUrl]
// Default site URL: https://<publicHost><basePath> from project.config.json.
// GitHub Pages cannot set custom headers, so there is no CSP frame-ancestors allow-list. This checks
// that nothing blocks framing in Teams (no X-Frame-Options, no restrictive frame-ancestors, no
// COOP/COEP), that every route answers 200 as text/html at its trailing-slash URL, and that the
// engine wasm is served as application/wasm with its full size.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, pdfcraftVersion, REQUIRED_ROUTES, DIST, existsSync, fail } from "./lib.mjs";

let cfg;
try {
  cfg = loadConfig();
} catch (e) {
  fail(e.message);
}
const site = (process.argv[2] ?? cfg.siteUrl).replace(/\/?$/, "/");
const errors = [];

const routes = ["", ...REQUIRED_ROUTES.map((r) => `${r}/`)];
for (const r of routes) {
  const res = await fetch(site + r, { redirect: "manual" });
  const ct = res.headers.get("content-type") ?? "";
  console.log(`GET ${site + r} -> ${res.status} ${ct}`);
  if (res.status !== 200) errors.push(`${site + r}: status ${res.status}, expected 200`);
  if (!/^text\/html\b/.test(ct)) errors.push(`${site + r}: content-type "${ct}", expected text/html`);
  for (const h of ["x-frame-options", "cross-origin-opener-policy", "cross-origin-embedder-policy"]) {
    if (res.headers.has(h)) errors.push(`${site + r}: ${h}: ${res.headers.get(h)} would break the Teams iframe`);
  }
  const csp = res.headers.get("content-security-policy") ?? "";
  if (/frame-ancestors/i.test(csp) && !/https:\/\/teams\.microsoft\.com/.test(csp)) errors.push(`${site + r}: CSP frame-ancestors excludes Teams: ${csp}`);
  await res.body?.cancel();
}

// The engine wasm, using the real file name and size from the local build output.
const v = pdfcraftVersion();
const dir = join(DIST, "pdfcraft", v);
const wasm = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".wasm")) : [];
if (wasm.length === 0) errors.push(`no local dist/pdfcraft/${v}/*.wasm to compare against; run pnpm build first`);
for (const n of wasm) {
  const url = `${site}pdfcraft/${encodeURIComponent(v)}/${n}`;
  const res = await fetch(url, { method: "HEAD" });
  const ct = res.headers.get("content-type") ?? "";
  const len = res.headers.get("content-length");
  console.log(`HEAD ${url} -> ${res.status} ${ct} ${len ?? "?"} bytes`);
  if (res.status !== 200) errors.push(`${url}: status ${res.status}`);
  if (!/^application\/wasm\b/.test(ct)) errors.push(`${url}: served as "${ct}", expected application/wasm`);
  const size = statSync(join(dir, n)).size;
  if (len !== null && !res.headers.has("content-encoding") && Number(len) !== size) errors.push(`${url}: content-length ${len}, local file is ${size}`);
}

if (errors.length) fail(errors);
console.log(`OK: ${site} serves all routes framable by Teams and the engine wasm as application/wasm.`);
