// GitHub Pages limits (https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits):
// a published site may be no larger than 1 GB. Checked conservatively as 10^9 bytes.
// The Pages artifact step (actions/upload-pages-artifact) silently drops dot-files and dereferences
// symlinks, so either one in the output means the deployed site would differ from what was checked.
// Usage: node scripts/check-deploy-limits.mjs [dir]   (default: dist)
import { resolve, basename, relative } from "node:path";
import { DIST, existsSync, walk, walkDirs, fail } from "./lib.mjs";

export const MAX_SITE_BYTES = 1_000_000_000;

const dir = process.argv[2] ? resolve(process.argv[2]) : DIST;
if (!existsSync(dir)) fail(`deploy output ${dir} does not exist. Run pnpm build first.`);

const links = [];
const files = walk(dir, links);
const errors = links.map((l) => `${relative(dir, l)} is a symlink`);
for (const p of [...files.map((f) => f.path), ...walkDirs(dir)]) {
  if (basename(p).startsWith(".")) errors.push(`${relative(dir, p)} is a dot-file or dot-directory (excluded from the Pages artifact)`);
}
const total = files.reduce((a, f) => a + f.size, 0);
if (total > MAX_SITE_BYTES) errors.push(`site is ${total} bytes, over the GitHub Pages 1 GB published-site limit`);

if (errors.length) fail(errors);
const largest = files.reduce((a, f) => (f.size > a.size ? f : a), { size: 0, path: "" });
console.log(
  `OK: ${files.length} files, ${(total / 1048576).toFixed(1)} MiB total (limit 1 GB); largest ${relative(dir, largest.path)} ${(largest.size / 1048576).toFixed(1)} MiB.`,
);
