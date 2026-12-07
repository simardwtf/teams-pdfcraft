// Static-only guard: no functions/ directory, no _worker.js, and wrangler config that
// declares nothing except pages_build_output_dir (any other key, including name, is rejected).
// Checks the repo root (and web/, scripts/, public/ top level) and the deploy output (recursively).
import { readFileSync } from "node:fs";
import { join, basename } from "node:path";
import { ROOT, DIST, existsSync, walk, walkDirs, rel, fail } from "./lib.mjs";

const errors = [];
const ALLOWED_KEYS = new Set(["pages_build_output_dir"]);

function checkTop(dir) {
  if (existsSync(join(dir, "functions"))) errors.push(`${rel(join(dir, "functions"))} exists (Pages Functions are not allowed)`);
  if (existsSync(join(dir, "_worker.js"))) errors.push(`${rel(join(dir, "_worker.js"))} exists (Workers are not allowed)`);
  for (const n of ["wrangler.toml", "wrangler.json", "wrangler.jsonc"]) checkWrangler(join(dir, n));
}

function stripJsonComments(s) {
  let out = "";
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      out += c;
      if (c === "\\") out += s[++i];
      else if (c === '"') inStr = false;
    } else if (c === '"') {
      inStr = true;
      out += c;
    } else if (c === "/" && s[i + 1] === "/") {
      while (i < s.length && s[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && s[i + 1] === "*") {
      i += 2;
      while (i < s.length && !(s[i] === "*" && s[i + 1] === "/")) i++;
      i++;
    } else out += c;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

function checkWrangler(p) {
  if (!existsSync(p)) return;
  const text = readFileSync(p, "utf8");
  const name = basename(p);
  const bad = (k) => errors.push(`${rel(p)} declares "${k}"; only pages_build_output_dir is allowed`);
  if (name.endsWith(".toml")) {
    let sawOutput = false;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/\s+#.*$/, "").trim();
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("[")) {
        bad(line);
        continue;
      }
      const m = /^([A-Za-z0-9_.-]+)\s*=/.exec(line);
      if (!m) {
        bad(line);
        continue;
      }
      if (!ALLOWED_KEYS.has(m[1])) bad(m[1]);
      if (m[1] === "pages_build_output_dir") sawOutput = true;
    }
    if (!sawOutput) errors.push(`${rel(p)} must declare pages_build_output_dir`);
  } else {
    let j;
    try {
      j = JSON.parse(stripJsonComments(text));
    } catch (e) {
      errors.push(`${rel(p)} is not parseable: ${e.message}`);
      return;
    }
    for (const k of Object.keys(j)) if (!ALLOWED_KEYS.has(k)) bad(k);
    if (!("pages_build_output_dir" in j)) errors.push(`${rel(p)} must declare pages_build_output_dir`);
  }
}

checkTop(ROOT);
for (const sub of ["web", "scripts", "public"]) if (existsSync(join(ROOT, sub))) checkTop(join(ROOT, sub));

if (existsSync(DIST)) {
  for (const d of walkDirs(DIST)) if (basename(d) === "functions" && d !== join(DIST, "pdfcraft")) errors.push(`${rel(d)} is a functions/ directory in the deploy output`);
  if (existsSync(join(DIST, "functions"))) errors.push("dist/functions exists");
  for (const f of walk(DIST)) {
    if (basename(f.path) === "_worker.js") errors.push(`${rel(f.path)} is a _worker.js in the deploy output`);
    if (/(^|[\\/])_worker\.js[\\/]/.test(f.path.slice(DIST.length))) errors.push(`${rel(f.path)} is inside a _worker.js directory`);
  }
} else {
  console.warn("note: dist/ does not exist yet; checked repo only.");
}

if (errors.length) fail(errors);
console.log("OK: no functions/, no _worker.js, wrangler config clean.");
