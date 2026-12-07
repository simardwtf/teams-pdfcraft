// Phase 6: the single production deploy. Order: config guard, full verification, then wrangler exactly once (no retry).
// Requires CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID in the environment or a prior `wrangler login`.
import { spawnSync } from "node:child_process";
import { ROOT, loadConfig, fail } from "./lib.mjs";

const run = (cmd, args) => spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });

if (run("node", ["scripts/check-config.mjs"]).status !== 0) fail("check-config failed: deploy is waiting on config. Nothing was built or deployed.");
// build, limits, no-functions, headers, tests, teams package, secret scan
if (run("pnpm", ["verify"]).status !== 0) fail("verification failed; not deploying.");

const { pagesProject } = loadConfig();
const r = run("pnpm", ["exec", "wrangler", "pages", "deploy", "dist", "--project-name", pagesProject, "--branch", "main"]);
if (r.status !== 0) fail("wrangler pages deploy failed. Write the error in BLOCKERS.md and stop; do not retry in a loop.");
console.log("Deployed once. Now run: pnpm check:live");
