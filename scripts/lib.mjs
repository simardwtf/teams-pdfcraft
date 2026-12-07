// Shared helpers for repo scripts. Pure Node, no dependencies.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DIST = join(ROOT, "dist");

export const PLACEHOLDER_HOST = "pdf.votredomaine.com";
export const PLACEHOLDER_APP_ID = "00000000-0000-0000-0000-000000000000";

export function loadConfig() {
  const cfg = JSON.parse(readFileSync(join(ROOT, "project.config.json"), "utf8"));
  return {
    publicHost: String(cfg.publicHost ?? "").trim().toLowerCase(),
    pagesProject: String(cfg.pagesProject ?? "").trim(),
    entraAppId: String(cfg.entraAppId ?? "").trim().toLowerCase(),
  };
}

/** Returns the pinned PdfCraft version string from vendor/pdfcraft/VERSION.txt line 1. */
export function pdfcraftVersion() {
  const first = readFileSync(join(ROOT, "vendor", "pdfcraft", "VERSION.txt"), "utf8").split(/\r?\n/)[0];
  const m = /PdfCraft version:\s*([0-9A-Za-z][0-9A-Za-z.+-]*)/.exec(first);
  if (!m) throw new Error(`Cannot parse version from vendor/pdfcraft/VERSION.txt line 1: ${first}`);
  return m[1];
}

/** Recursively lists files as { path, size }. Does not follow symlinks into directories. */
export function walk(dir) {
  const out = [];
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) out.push({ path: p, size: statSync(p).size });
    }
  }
  return out;
}

/** Recursively lists directory paths. */
export function walkDirs(dir) {
  const out = [];
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) {
        const p = join(d, e.name);
        out.push(p);
        stack.push(p);
      }
    }
  }
  return out;
}

export const rel = (p) => relative(ROOT, p).split("\\").join("/");
export { existsSync };

export function fail(lines) {
  for (const l of [].concat(lines)) console.error(`FAIL: ${l}`);
  process.exit(1);
}
