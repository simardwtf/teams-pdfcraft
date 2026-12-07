// Placeholder guard. Phase 6 (deploy) must run this first and stop on failure.
import { loadConfig, PLACEHOLDER_HOST, fail } from "./lib.mjs";

const { publicHost, pagesProject, entraAppId } = loadConfig();
const errors = [];

if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(entraAppId)) {
  errors.push(`entraAppId is not a GUID: "${entraAppId}"`);
} else if (/^[0-]+$/.test(entraAppId)) {
  errors.push("entraAppId is still all zeros. Set it in project.config.json.");
}

if (publicHost === PLACEHOLDER_HOST) {
  errors.push(`publicHost is still the placeholder ${PLACEHOLDER_HOST}. Set it in project.config.json.`);
} else if (
  !/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(publicHost) ||
  publicHost.endsWith(".pages.dev")
) {
  errors.push(`publicHost "${publicHost}" must be a custom domain host name (no scheme, no path, not *.pages.dev).`);
}

if (!/^[a-z0-9][a-z0-9-]{0,56}[a-z0-9]$/.test(pagesProject)) {
  errors.push(`pagesProject "${pagesProject}" is not a valid Cloudflare Pages project name.`);
}

if (errors.length) fail(errors);
console.log(`OK: config set (host ${publicHost}, project ${pagesProject}, app ${entraAppId}).`);
