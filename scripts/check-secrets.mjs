// Scans git-tracked files (plus untracked, non-ignored files) for .env files and token-like strings.
import { readFileSync, statSync } from "node:fs";
import { join, basename } from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT, fail } from "./lib.mjs";

const r = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "buffer", maxBuffer: 1 << 28 });
if (r.status !== 0) fail("git ls-files failed");
const files = r.stdout.toString("utf8").split("\0").filter(Boolean);

const errors = [];
const SKIP_EXT = /\.(png|jpe?g|gif|ico|wasm|onnx|zip|woff2?|ttf|pdf|bin)$/i;
// Vendored engine and the lockfile carry integrity hashes; docs describe the patterns by name.
const SKIP_PATH = /^(vendor\/pdfcraft\/(web|build)\/|pnpm-lock\.yaml$|scripts\/check-secrets\.mjs$|docs\/)/;
const patterns = [
  [/CLOUDFLARE_API_TOKEN[ \t]*=[ \t]*\S+/, "CLOUDFLARE_API_TOKEN assignment"],
  [/client_secret/i, "client_secret"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, "GitHub token"],
  [/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\b/, "JWT"],
  [/(?<![0-9a-fA-F-])[0-9a-fA-F]{64,}(?![0-9a-fA-F])/, "long hex string"],
  [/(?<![A-Za-z0-9+/=_-])[A-Za-z0-9+/]{80,}={0,2}(?![A-Za-z0-9+/=])/, "long base64 string"],
];

for (const f of files) {
  const b = basename(f);
  if ((b === ".env" || b.startsWith(".env.")) && b !== ".env.example") errors.push(`${f}: env file is tracked/unignored`);
  if (/(^|\/)env\/.*\.local$/.test(f)) errors.push(`${f}: local env file`);
  if (SKIP_EXT.test(f) || SKIP_PATH.test(f)) continue;
  let text;
  try {
    if (statSync(join(ROOT, f)).size > 2_000_000) continue;
    text = readFileSync(join(ROOT, f), "utf8");
  } catch {
    continue; // deleted
  }
  const lines = text.split(/\r?\n/);
  for (const [re, label] of patterns) {
    const hit = lines.find((line) => {
      const m = re.exec(line);
      if (!m) return false;
      // documentation-style placeholders: CLOUDFLARE_API_TOKEN=<token> / ${{ secrets... }}
      if (label.startsWith("CLOUDFLARE") && /[<$]/.test(m[0])) return false;
      // published checksums / integrity digests are not secrets
      if (label.startsWith("long ") && /sha-?\d{3}|checksum|digest|integrity/i.test(line)) return false;
      if (label === "long hex string" && /(^|\/)SHA256SUMS\.txt$/.test(f)) return false;
      return true;
    });
    if (hit !== undefined) errors.push(`${f}: ${label}`);
  }
}
if (errors.length) fail(errors);
console.log(`OK: scanned ${files.length} files; no env files or token-like strings (docs/, lockfile and vendored engine excluded from content scan).`);
