// GitHub Pages static-hosting guard.
// GitHub Pages serves files only: it runs no functions or workers and ignores header, redirect and
// server config files, so any such file would be a false assurance. This check fails if one exists
// in the repo's build inputs or the deploy output, verifies the directory-route layout and the
// basePath of absolute URLs in the built HTML, requires the engine's licence files to ship, and
// requires every workflow to be manual-only (workflow_dispatch).
import { readFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import { ROOT, DIST, REQUIRED_ROUTES, loadConfig, pdfcraftVersion, existsSync, walk, walkDirs, rel, fail } from "./lib.mjs";

const errors = [];
let cfg;
try {
  cfg = loadConfig();
} catch (e) {
  fail(e.message);
}

/** Files and directories that only mean something to other hosts or to a server runtime. */
const HOST_FILES = new Set([
  "_headers",
  "_redirects",
  "_routes.json",
  "_worker.js",
  ".htaccess",
  "wrangler.toml",
  "wrangler.json",
  "wrangler.jsonc",
  "netlify.toml",
  "vercel.json",
  "staticwebapp.config.json",
  "cname",
]);
const isHostFile = (p) => HOST_FILES.has(basename(p).toLowerCase());

// 1. Build inputs (top level of the repo, web/ and scripts/).
for (const d of [ROOT, join(ROOT, "web"), join(ROOT, "scripts"), join(ROOT, "public")]) {
  if (!existsSync(d)) continue;
  for (const n of readdirSync(d)) {
    if (n.toLowerCase() === "functions" || isHostFile(n)) errors.push(`${rel(join(d, n))}: GitHub Pages has no functions and ignores host config files`);
  }
}
if (existsSync(join(ROOT, "public"))) errors.push("public/ exists; GitHub Pages ignores _headers/_redirects and Vite's publicDir is disabled, so nothing there would ship");

// 2. Deploy output.
if (!existsSync(DIST)) fail([...errors, "dist/ does not exist. Run pnpm build first."]);
for (const d of walkDirs(DIST)) if (basename(d).toLowerCase() === "functions") errors.push(`${rel(d)}: functions/ directory in the deploy output`);
const files = walk(DIST);
for (const f of files) if (isHostFile(f.path)) errors.push(`${rel(f.path)}: host config file in the deploy output (GitHub Pages ignores it)`);

if (!existsSync(join(DIST, "index.html"))) errors.push("dist/index.html missing (site root)");
for (const r of REQUIRED_ROUTES) if (!existsSync(join(DIST, r, "index.html"))) errors.push(`dist/${r}/index.html missing (route ${cfg.basePath}${r}/)`);
for (const n of readdirSync(DIST)) {
  if (n.endsWith(".html") && n !== "index.html" && n !== "404.html") errors.push(`dist/${n}: pages must be <name>/index.html so the route is ${cfg.basePath}<name>/`);
}

// Root-relative URLs in our HTML must stay under basePath (catches a wrong Vite base).
const v = pdfcraftVersion();
const engineDir = join(DIST, "pdfcraft", v);
for (const f of files) {
  if (!f.path.endsWith(".html") || f.path.startsWith(engineDir)) continue;
  const html = readFileSync(f.path, "utf8");
  for (const m of html.matchAll(/\b(?:src|href|action)\s*=\s*["'](\/[^"']*)["']/gi)) {
    if (m[1].startsWith("//") || !m[1].startsWith(cfg.basePath)) errors.push(`${rel(f.path)}: ${m[1]} is outside basePath ${cfg.basePath}`);
  }
}

for (const n of ["LICENSE-MIT", "LICENSE-APACHE", "NOTICE", "ATTRIBUTION.md", "licenses"]) {
  if (!existsSync(join(engineDir, n))) errors.push(`dist/pdfcraft/${v}/${n} missing: engine licence and attribution files must ship`);
}

// 3. Workflows: manual dispatch only.
const wfDir = join(ROOT, ".github", "workflows");
if (existsSync(wfDir)) {
  for (const n of readdirSync(wfDir)) {
    if (!/\.ya?ml$/.test(n)) continue;
    const lines = readFileSync(join(wfDir, n), "utf8").split(/\r?\n/);
    const i = lines.findIndex((l) => /^["']?on["']?\s*:/.test(l));
    if (i < 0) {
      errors.push(`.github/workflows/${n}: no top-level on: trigger`);
      continue;
    }
    const inline = lines[i].replace(/^["']?on["']?\s*:/, "").replace(/#.*$/, "").trim();
    let triggers;
    if (inline) triggers = inline.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim()).filter(Boolean);
    else {
      triggers = [];
      for (const l of lines.slice(i + 1)) {
        if (/^\S/.test(l)) break;
        const m = /^ {2}([A-Za-z_]+)\s*:/.exec(l);
        if (m) triggers.push(m[1]);
      }
    }
    if (triggers.join(",") !== "workflow_dispatch") errors.push(`.github/workflows/${n}: triggers [${triggers.join(", ")}]; only workflow_dispatch is allowed`);
  }
}

if (errors.length) fail(errors);
console.log(`OK: static GitHub Pages output for ${cfg.siteUrl}: no functions or host config files, directory routes present, URLs under ${cfg.basePath}, engine licences present, workflows manual-only.`);
