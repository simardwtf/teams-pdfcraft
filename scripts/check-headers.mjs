// Static checks of the _headers file that will be deployed (public/_headers, or dist/_headers if built).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, DIST, existsSync, fail } from "./lib.mjs";

const p = existsSync(join(DIST, "_headers")) ? join(DIST, "_headers") : join(ROOT, "public", "_headers");
const t = readFileSync(p, "utf8");
const errors = [];
if (/x-frame-options/i.test(t)) errors.push("X-Frame-Options must not be set");
if (/cross-origin-(opener|embedder)-policy/i.test(t)) errors.push("COOP/COEP must not be set");
const fa = /Content-Security-Policy:\s*frame-ancestors\s+([^\r\n]+)/i.exec(t);
if (!fa) errors.push("frame-ancestors CSP missing");
else {
  const hosts = fa[1].trim().split(/\s+/);
  const need = ["'self'", "https://teams.microsoft.com", "https://*.teams.microsoft.com", "https://*.cloud.microsoft", "https://*.office.com", "https://*.microsoft365.com", "https://outlook.office.com"];
  for (const n of need) if (!hosts.includes(n)) errors.push(`frame-ancestors lacks ${n}`);
  for (const h of hosts) if (/^https:\/\/\*\.microsoft\.com$/.test(h) || h === "*" || h === "https:") errors.push(`frame-ancestors too wide: ${h}`);
}
if (!/\/pdfcraft\/\*\s*\r?\n\s*Cache-Control:\s*public, max-age=31536000, immutable/i.test(t)) errors.push("/pdfcraft/* immutable cache rule missing");
if (!/\/assets\/\*\s*\r?\n\s*Cache-Control:\s*public, max-age=31536000, immutable/i.test(t)) errors.push("/assets/* immutable cache rule missing");
if (errors.length) fail(errors);
console.log(`OK: ${p} headers valid.`);
