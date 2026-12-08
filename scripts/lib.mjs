// Shared helpers for repo scripts. Pure Node, no dependencies.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DIST = join(ROOT, "dist");

export const PLACEHOLDER_APP_ID = "00000000-0000-0000-0000-000000000000";
export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Routes the Teams manifest and Entra registration depend on; each is <basePath><route>/index.html. */
export const REQUIRED_ROUTES = ["tab", "config", "auth-start", "auth-end"];

/**
 * Reads project.config.json. The site is a GitHub Pages project site:
 * publicHost "<owner>.github.io", basePath "/<repo>/". ENTRA_APP_ID in the environment overrides
 * entraAppId, exactly as the Vite build does. Structural errors throw; deploy readiness
 * (non-zero app ID, matching repository) is checked by check-config.mjs.
 */
export function loadConfig() {
  const cfg = JSON.parse(readFileSync(join(ROOT, "project.config.json"), "utf8"));
  const publicHost = String(cfg.publicHost ?? "").trim();
  const basePath = String(cfg.basePath ?? "").trim();
  const entraAppId = (process.env.ENTRA_APP_ID?.trim() || String(cfg.entraAppId ?? "").trim()).toLowerCase();
  const host = /^([a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?)\.github\.io$/.exec(publicHost);
  if (!host) throw new Error(`project.config.json publicHost must be "<owner>.github.io" in lower case, got "${publicHost}"`);
  const base = /^\/([A-Za-z0-9._-]+)\/$/.exec(basePath);
  if (!base || base[1] === "." || base[1] === "..") throw new Error(`project.config.json basePath must be "/<repo>/", got "${basePath}"`);
  if (!GUID.test(entraAppId)) throw new Error(`entraAppId is not a GUID: "${entraAppId}"`);
  return {
    publicHost,
    basePath,
    entraAppId,
    owner: host[1],
    repo: base[1],
    /** https://<host><basePath>, with trailing slash. */
    siteUrl: `https://${publicHost}${basePath}`,
  };
}

/** Returns the pinned PdfCraft version string from vendor/pdfcraft/VERSION.txt line 1. */
export function pdfcraftVersion() {
  const first = readFileSync(join(ROOT, "vendor", "pdfcraft", "VERSION.txt"), "utf8").split(/\r?\n/)[0];
  const m = /PdfCraft version:\s*([0-9A-Za-z][0-9A-Za-z.+-]*)/.exec(first);
  if (!m) throw new Error(`Cannot parse version from vendor/pdfcraft/VERSION.txt line 1: ${first}`);
  return m[1];
}

/** Recursively lists files as { path, size }. Symlinks are reported in `links`, never followed. */
export function walk(dir, links = []) {
  const out = [];
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isSymbolicLink()) links.push(p);
      else if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) out.push({ path: p, size: statSync(p).size });
    }
  }
  return out;
}

/** Recursively lists directory paths (symlinks are not followed). */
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
