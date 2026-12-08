// Deploy gate. The Pages workflow runs this first and stops on failure; nothing is built or deployed
// while the Entra app ID is the all-zero placeholder or the config does not match the repository.
import { loadConfig, PLACEHOLDER_APP_ID, fail } from "./lib.mjs";

let cfg;
try {
  cfg = loadConfig();
} catch (e) {
  fail(e.message);
}
const errors = [];

if (cfg.entraAppId === PLACEHOLDER_APP_ID) {
  errors.push("entraAppId is still all zeros. Register the Entra app and set it in project.config.json (see docs/entra.md).");
}

// In GitHub Actions, the config must describe the repository being deployed: a project site of
// <owner>/<repo> is served at https://<owner>.github.io/<repo>/.
const repository = process.env.GITHUB_REPOSITORY;
if (repository && repository.toLowerCase() !== `${cfg.owner}/${cfg.repo}`.toLowerCase()) {
  errors.push(`project.config.json describes ${cfg.owner}/${cfg.repo} (${cfg.siteUrl}) but this is ${repository}.`);
}

if (errors.length) fail(errors);
console.log(`OK: config set (site ${cfg.siteUrl}, app ${cfg.entraAppId}).`);
