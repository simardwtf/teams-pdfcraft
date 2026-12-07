# Toolchain

Versions that actually ran on the build machine (Windows 11, x64, 2026-12-07). Nothing was installed except where noted.

| Tool | Version | Source / note |
|---|---|---|
| git | 2.55.0.windows.3 | already installed |
| GitHub CLI (`gh`) | 2.98.0 (2026-08-20) | already installed |
| Node.js | 24.19.0 | already installed. The spec asks for 22+; 24 satisfies it. `engines.node` is `>=22` |
| npm | 11.17.0 | ships with Node |
| corepack | 0.35.0 | present but not used for pnpm (see below) |
| pnpm | 12.21.0 | pinned as `"packageManager": "pnpm@12.21.0"` in `package.json`; already installed globally via npm (`npm install -g pnpm@12.21.0` is the fallback when corepack cannot provide the pin) |
| Wrangler | 4.171.0 | repo devDependency, run as `pnpm exec wrangler`; not installed globally |
| Microsoft 365 Agents Toolkit CLI (`atk`) | 1.1.19 | installed by this run with `npm install -g @microsoft/m365agentstoolkit-cli`; used only to validate and package the manifest |
| Rust / cargo | not installed | only needed if the PdfCraft wasm is rebuilt; `scripts/bootstrap.ps1 -NeedRust` installs `rustup`, stable and `wasm32-unknown-unknown` |

## pnpm 12 notes

- pnpm reads settings only from the root `pnpm-workspace.yaml`. It holds `packages: [web]`, `allowBuilds` (esbuild and workerd, which Wrangler needs) and `minimumReleaseAgeExclude` for a just-released `@azure/msal-browser`.
- Install with `pnpm install --frozen-lockfile`.

## Bootstrap

`scripts/bootstrap.ps1` repeats the Windows steps and is safe to re-run: it checks each tool, installs it with `winget` only if missing, refreshes `PATH`, rechecks, installs the pinned pnpm and `atk`, and runs `pnpm install --frozen-lockfile`. If `winget` is missing it stops and says to install App Installer from the Microsoft Store.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\bootstrap.ps1
```

## Repo scripts

| Command | What it does |
|---|---|
| `pnpm build` | builds `web/` with Vite, then `scripts/assemble.mjs` builds `dist/` (single origin) |
| `pnpm test` | Vitest unit tests in `web/` |
| `pnpm check:config` | placeholder guard (fails while `project.config.json` holds placeholders) |
| `pnpm check:limits` | fails on any file over 25 MiB or more than 20,000 files in `dist/` |
| `pnpm check:functions` | fails on `functions/`, `_worker.js`, or Wrangler config with anything but `pages_build_output_dir` |
| `pnpm check:headers` | static checks of `_headers` (no X-Frame-Options, no COOP/COEP, frame-ancestors list) |
| `pnpm check:secrets` | fails on tracked `.env` files and token-like strings |
| `pnpm package:teams` | renders the manifest, runs `atk validate` and `atk package`, builds `teams-app/build/appPackage.zip` |
| `pnpm verify` | build, limits, no-functions, tests, package, secrets |
| `pnpm deploy:once` | Phase 6 only: config guard, guards, then one `wrangler pages deploy` (no retry) |
| `pnpm check:live [url]` | after deploy: curl-style check of CSP, no X-Frame-Options/COOP/COEP, `.wasm` content type |

## Engine acquisition (clean checkout)

`vendor/pdfcraft/.gitignore` keeps the release zip and the pristine main `*_bg.wasm` (111 MiB, over GitHub's 100 MB push limit) out of git. A clean checkout, including the GitHub Action, therefore has the engine's `index.html` and glue but not its wasm. `pnpm build` (via `scripts/assemble.mjs`) now fails closed in that case: it checks that every local file `index.html` references exists in `dist/pdfcraft/<version>/`, stays inside that directory, is non-empty, matches its SRI hash where one is given, and that wasm files start with the `\0asm` magic. Nothing is faked.

Only a size-optimised engine under 25 MiB per file can be deployed, and it must be committed (or otherwise available to CI) in `vendor/pdfcraft/build/`, which `assemble.mjs` prefers over the pristine release. The pristine release can be re-acquired for local inspection only (it fails `pnpm check:limits`):

```powershell
gh release download v0.23.2 -R storytold/pdfcraft -p "pdfcraft-web-0.23.2.zip" -p SHA256SUMS.txt -D vendor/pdfcraft
# compare the SHA256 with vendor/pdfcraft/VERSION.txt, then extract:
Get-FileHash vendor\pdfcraft\pdfcraft-web-0.23.2.zip -Algorithm SHA256
tar -xf vendor\pdfcraft\pdfcraft-web-0.23.2.zip -C vendor\pdfcraft\web
```

`node scripts/test-assemble-guard.mjs` verifies the fail-closed behaviour (missing, empty, non-wasm and tampered files) in a temp directory without touching `dist/`.
