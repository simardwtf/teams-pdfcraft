// Cloudflare Pages Free limits: 25 MiB per file, 20,000 files per deployment.
// Usage: node scripts/check-deploy-limits.mjs [dir]   (default: dist)
// On a too-large file: do NOT split it. Record it in BLOCKERS.md and stop.
import { resolve } from "node:path";
import { DIST, existsSync, walk, fail } from "./lib.mjs";

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES = 20000;

const dir = process.argv[2] ? resolve(process.argv[2]) : DIST;
if (!existsSync(dir)) fail(`deploy output ${dir} does not exist. Run pnpm build first.`);

const files = walk(dir);
const errors = [];
for (const f of files) {
  if (f.size > MAX_FILE_BYTES) {
    errors.push(
      `${f.path} is ${f.size} bytes (${(f.size / 1048576).toFixed(2)} MiB), over the ${MAX_FILE_BYTES}-byte (25 MiB) limit`,
    );
  }
}
if (files.length > MAX_FILES) errors.push(`${files.length} files, over the ${MAX_FILES} file limit`);

if (errors.length) {
  errors.push("Do not split or externally host the file. Write it in BLOCKERS.md and stop.");
  fail(errors);
}
const total = files.reduce((a, f) => a + f.size, 0);
console.log(`OK: ${files.length} files, ${(total / 1048576).toFixed(1)} MiB total, none over 25 MiB (${dir}).`);
