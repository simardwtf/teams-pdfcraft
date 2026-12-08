// Renders teams-app/manifest.json with the entraAppId from project.config.json, checks that every
// https URL is under the GitHub Pages site and every validDomain is its host, validates it with
// atk validate, and writes teams-app/build/appPackage.zip (exactly manifest.json, color.png,
// outline.png) with a dependency-free zip writer. `atk package` is not used: it requires an
// m365agents.yml project scaffold.
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync, crc32 } from "node:zlib";
import { spawnSync } from "node:child_process";
import { ROOT, loadConfig, PLACEHOLDER_APP_ID, fail } from "./lib.mjs";

let cfg;
try {
  cfg = loadConfig();
} catch (e) {
  fail(e.message);
}
const appDir = join(ROOT, "teams-app");
const build = join(appDir, "build");
const staging = join(build, "stage");
const zip = join(build, "appPackage.zip");

for (const f of ["manifest.json", "color.png", "outline.png"]) {
  if (!existsSync(join(appDir, f))) fail(`teams-app/${f} is missing`);
}

rmSync(build, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });

const text = readFileSync(join(appDir, "manifest.json"), "utf8").replaceAll(PLACEHOLDER_APP_ID, cfg.entraAppId);
const parsed = JSON.parse(text); // must still be valid JSON

// Manifest URLs are literal; they must match project.config.json.
const urlErrors = [];
(function visit(v, path) {
  if (typeof v === "string") {
    if (/^https?:\/\//i.test(v) && path !== "$schema" && !v.startsWith(cfg.siteUrl)) urlErrors.push(`${path} = ${v} is not under ${cfg.siteUrl}`);
  } else if (v && typeof v === "object") for (const [k, c] of Object.entries(v)) visit(c, path ? `${path}.${k}` : k);
})(parsed, "");
for (const d of parsed.validDomains ?? []) if (d !== cfg.publicHost) urlErrors.push(`validDomains contains ${d}; only ${cfg.publicHost} is allowed`);
if (urlErrors.length) fail(urlErrors);
writeFileSync(join(staging, "manifest.json"), text);
copyFileSync(join(appDir, "color.png"), join(staging, "color.png"));
copyFileSync(join(appDir, "outline.png"), join(staging, "outline.png"));

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", shell: process.platform === "win32" });
  process.stdout.write(r.stdout ?? "");
  process.stderr.write(r.stderr ?? "");
  if (r.status !== 0) fail(`${cmd} ${args[0]} failed (exit ${r.status}). Is atk installed? npm install -g @microsoft/m365agentstoolkit-cli`);
}

const manifest = join(staging, "manifest.json");
run("atk", ["validate", "--manifest-file", `"${manifest}"`, "--output-folder", `"${staging}"`, "--telemetry", "false"]);

// Minimal ZIP (deflate) writer; exactly the three package files, in this order.
const NAMES = ["manifest.json", "color.png", "outline.png"];
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1; // fixed date: reproducible output
const locals = [];
const centrals = [];
let offset = 0;
for (const name of NAMES) {
  const data = readFileSync(join(staging, name));
  const comp = deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const nameBuf = Buffer.from(name, "utf8");
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0);
  lh.writeUInt16LE(20, 4); // version needed
  lh.writeUInt16LE(0x0800, 6); // UTF-8 names
  lh.writeUInt16LE(8, 8); // deflate
  lh.writeUInt16LE(DOS_TIME, 10);
  lh.writeUInt16LE(DOS_DATE, 12);
  lh.writeUInt32LE(crc, 14);
  lh.writeUInt32LE(comp.length, 18);
  lh.writeUInt32LE(data.length, 22);
  lh.writeUInt16LE(nameBuf.length, 26);
  locals.push(lh, nameBuf, comp);
  const ch = Buffer.alloc(46);
  ch.writeUInt32LE(0x02014b50, 0);
  ch.writeUInt16LE(20, 4);
  ch.writeUInt16LE(20, 6);
  ch.writeUInt16LE(0x0800, 8);
  ch.writeUInt16LE(8, 10);
  ch.writeUInt16LE(DOS_TIME, 12);
  ch.writeUInt16LE(DOS_DATE, 14);
  ch.writeUInt32LE(crc, 16);
  ch.writeUInt32LE(comp.length, 20);
  ch.writeUInt32LE(data.length, 24);
  ch.writeUInt16LE(nameBuf.length, 28);
  ch.writeUInt32LE(offset, 42);
  centrals.push(ch, nameBuf);
  offset += lh.length + nameBuf.length + comp.length;
}
const cdSize = centrals.reduce((a, b) => a + b.length, 0);
const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(NAMES.length, 8);
eocd.writeUInt16LE(NAMES.length, 10);
eocd.writeUInt32LE(cdSize, 12);
eocd.writeUInt32LE(offset, 16);
writeFileSync(zip, Buffer.concat([...locals, ...centrals, eocd]));

// Verify by reading the archive back with the system archive tool.
const list = spawnSync("tar", ["-tf", zip], { encoding: "utf8" });
const names = (list.stdout ?? "").split(/\r?\n/).filter(Boolean).map((n) => n.replace(/^\.\//, ""));
if (list.status !== 0 || names.join(",") !== NAMES.join(",")) fail(`appPackage.zip must contain exactly ${NAMES.join(", ")}; found: ${names.join(", ")} (tar exit ${list.status})`);
console.log(`OK: ${zip} contains ${names.join(", ")}`);
