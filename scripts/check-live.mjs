// Post-deploy check (Phase 6 step 4). Usage: node scripts/check-live.mjs [baseUrl]
// Default base URL: https://<pagesProject>.pages.dev
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, pdfcraftVersion, DIST, existsSync, fail } from "./lib.mjs";

const cfg = loadConfig();
const base = (process.argv[2] ?? `https://${cfg.pagesProject}.pages.dev`).replace(/\/$/, "");
const errors = [];

async function head(path) {
  const r = await fetch(base + path, { method: "HEAD", redirect: "manual" });
  return r;
}

const tab = await head("/tab");
console.log(`HEAD /tab -> ${tab.status}`);
const csp = tab.headers.get("content-security-policy") ?? "";
if (!/frame-ancestors/.test(csp)) errors.push(`/tab: no frame-ancestors CSP header (got "${csp}")`);
else if (!/https:\/\/teams\.microsoft\.com/.test(csp)) errors.push("/tab: CSP does not allow teams.microsoft.com");
for (const h of ["x-frame-options", "cross-origin-opener-policy", "cross-origin-embedder-policy"]) {
  if (tab.headers.has(h)) errors.push(`/tab: unexpected ${h}: ${tab.headers.get(h)}`);
}
if (tab.status !== 200) errors.push(`/tab status ${tab.status}, expected 200`);

// .wasm content type, using a real file from the build output
const v = pdfcraftVersion();
const dir = join(DIST, "pdfcraft", v);
if (existsSync(dir)) {
  const wasm = readdirSync(dir).find((n) => n.endsWith(".wasm"));
  if (wasm) {
    const r = await head(`/pdfcraft/${v}/${wasm}`);
    const ct = r.headers.get("content-type") ?? "";
    console.log(`HEAD /pdfcraft/${v}/${wasm} -> ${r.status} ${ct}`);
    if (!/application\/wasm/.test(ct)) errors.push(`wasm served as "${ct}", expected application/wasm`);
    if (!/immutable/.test(r.headers.get("cache-control") ?? "")) errors.push("wasm not served with immutable cache");
  }
}
if (errors.length) fail(errors);
console.log("OK: live headers correct.");
