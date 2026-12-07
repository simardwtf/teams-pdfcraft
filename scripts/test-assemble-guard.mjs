// Focused check that scripts/assemble.mjs fails closed on an incomplete engine.
// Runs in a temp copy of the repo skeleton (the pristine engine with its wasm removed), never touching dist/.
// Usage: node scripts/test-assemble-guard.mjs   (needs web/dist and the pristine engine on disk)
import { cpSync, mkdtempSync, writeFileSync, appendFileSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { ROOT, pdfcraftVersion, fail } from "./lib.mjs";

const v = pdfcraftVersion();
const V = `vendor/pdfcraft/web/pdfcraft-web-${v}`;
const T = mkdtempSync(join(tmpdir(), "assemble-guard-"));
try {
  for (const d of ["scripts", "public", "web/dist"]) cpSync(join(ROOT, d), join(T, d), { recursive: true });
  mkdirSync(join(T, "vendor/pdfcraft"), { recursive: true });
  copyFileSync(join(ROOT, "vendor/pdfcraft/VERSION.txt"), join(T, "vendor/pdfcraft/VERSION.txt"));
  cpSync(join(ROOT, V), join(T, V), { recursive: true, filter: (s) => !/pdfcraft-web-[0-9a-f]+_bg\.wasm$/.test(s) });
  const wasmName = "pdfcraft-web-4f567adfec4b02d7_bg.wasm";
  const W = join(T, V, wasmName);
  const jsName = "pdfcraft-web-4f567adfec4b02d7.js";

  const run = () => spawnSync("node", ["scripts/assemble.mjs"], { cwd: T, encoding: "utf8" });
  const bad = [];
  const expect = (label, r, ok, needle) => {
    const out = r.stdout + r.stderr;
    const pass = ok ? r.status === 0 : r.status !== 0 && out.includes(needle);
    console.log(`${pass ? "PASS" : "FAIL"} ${label} (exit ${r.status})`);
    if (!pass) bad.push(`${label}: ${out.trim().split("\n").slice(-3).join(" | ")}`);
  };

  expect("missing wasm fails", run(), false, "referenced file missing");
  writeFileSync(W, "");
  expect("empty wasm fails", run(), false, "empty");
  writeFileSync(W, Buffer.from("this is not a webassembly module"));
  expect("non-wasm bytes fail", run(), false, "not a WebAssembly module");
  const real = join(ROOT, V, wasmName);
  try {
    copyFileSync(real, W);
  } catch {
    fail(`pristine wasm ${real} is not on disk; cannot run the positive case. See docs/toolchain.md (Engine acquisition).`);
  }
  expect("complete engine passes", run(), true);
  appendFileSync(join(T, V, jsName), "//tampered");
  expect("SRI mismatch fails", run(), false, "integrity mismatch");
  if (bad.length) fail(bad);
  console.log("OK: assemble fails closed on missing, empty, non-wasm and tampered engine files.");
} finally {
  rmSync(T, { recursive: true, force: true });
}
