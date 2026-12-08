// Assembles the GitHub Pages artifact in dist/ (served under the configured basePath):
//   /index.html                        site root page
//   /<page>/index.html                 every other web page (tab, config, auth-start, auth-end, ...),
//                                      so each route is a directory URL with a trailing slash
//   /assets/*                          hashed Vite assets
//   /pdfcraft/<version>/*              PdfCraft engine, extracted from the checksum-verified release zip
// GitHub Pages cannot set response headers, so no header or redirect files are produced.
import { cpSync, mkdirSync, rmSync, renameSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT, DIST, REQUIRED_ROUTES, rel, walk, fail } from "./lib.mjs";
import { enginePin, acquireEngineZip, engineFiles, writeEngine, checkEngineRefs } from "./engine.mjs";

const webDist = join(ROOT, "web", "dist");
if (!existsSync(webDist)) fail("web/dist is missing. Run pnpm build:web first.");

// Verify the engine before touching dist/.
let pin, files;
try {
  pin = enginePin();
  files = engineFiles(await acquireEngineZip(pin), pin);
} catch (e) {
  fail([e.message, "Engine acquisition failed. Do not deploy."]);
}

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

// 1. Web shell: <page>.html -> <page>/index.html (index.html stays at the root).
cpSync(webDist, DIST, { recursive: true });
if (!existsSync(join(DIST, "index.html"))) fail("web build did not produce index.html");
for (const f of readdirSync(DIST)) {
  if (!f.endsWith(".html") || f === "index.html") continue;
  const page = f.slice(0, -".html".length);
  if (existsSync(join(DIST, page))) fail(`dist/${page} already exists; cannot place ${f} at ${page}/index.html`);
  mkdirSync(join(DIST, page));
  renameSync(join(DIST, f), join(DIST, page, "index.html"));
}
for (const r of REQUIRED_ROUTES) if (!existsSync(join(DIST, r, "index.html"))) fail(`web build did not produce ${r}.html`);
if (!existsSync(join(DIST, "assets"))) fail("web build did not produce assets/");

// 2. Engine. Upstream server/header files (they set COOP and mean nothing on GitHub Pages) and
//    hosting docs are not runtime files; licence and attribution files ship with the engine.
const EXCLUDE = new Set(["_headers", ".htaccess", "hosting.md", "readme.md"]);
const target = join(DIST, "pdfcraft", pin.version);
const skip = (p) => {
  const name = p.split("/").pop().toLowerCase();
  return EXCLUDE.has(name) || name.startsWith(".") || name.endsWith(".zip");
};
const written = writeEngine(files, target, skip);
console.log(`assembled ${rel(DIST)}/: ${walk(DIST).length} files (engine ${pin.asset}, ${written} files)`);

// 3. Fail closed on an incomplete or tampered engine.
const { problems, refs, wasmRefs } = checkEngineRefs(target);
if (problems.length) fail([...problems, "The engine is incomplete. Do not deploy."]);
console.log(`engine check OK: ${refs.size} referenced files present (${wasmRefs.join(", ")})`);
