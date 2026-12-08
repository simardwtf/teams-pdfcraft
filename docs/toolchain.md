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
| Microsoft 365 Agents Toolkit CLI (`atk`) | 1.1.19 | installed by this run with `npm install -g @microsoft/m365agentstoolkit-cli`; used only to validate and package the manifest |
| Rust / cargo | not installed | only needed if the PdfCraft wasm is rebuilt; `scripts/bootstrap.ps1 -NeedRust` installs `rustup`, stable and `wasm32-unknown-unknown` |

## pnpm 12 notes

- pnpm reads settings only from the root `pnpm-workspace.yaml` (workspace packages, allowed install scripts, release-age exclusions).
- Install with `pnpm install --frozen-lockfile`.

## Bootstrap

`scripts/bootstrap.ps1` repeats the Windows steps and is safe to re-run: it checks each tool, installs it with `winget` only if missing, refreshes `PATH`, rechecks, installs the pinned pnpm and `atk`, and runs `pnpm install --frozen-lockfile`. If `winget` is missing it stops and says to install App Installer from the Microsoft Store.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\bootstrap.ps1
```

## Repo scripts

| Command | What it does |
|---|---|
| `pnpm fetch:engine` | downloads `pdfcraft-web-<version>.zip` from the official `storytold/pdfcraft` release, verifies its SHA256 against `vendor/pdfcraft/VERSION.txt`, extracts it to the gitignored `vendor/pdfcraft/web/` (needed before `pnpm build` and `pnpm --filter web dev`) |
| `pnpm build` | builds `web/` with Vite under base `/teams-pdfcraft/`, then `scripts/assemble.mjs` builds `dist/` (directory-index routes plus the engine) |
| `pnpm test` | Vitest unit tests in `web/` |
| `pnpm typecheck` | TypeScript check of `web/` |
| `pnpm test:scripts` | tests of the build/check scripts |
| `pnpm check:config` | deploy gate: fails while `entraAppId` is all zeros or the repository does not match |
| `pnpm check:limits` | fails if `dist/` exceeds the 1 GB GitHub Pages site limit or holds dotfiles/symlinks |
| `pnpm check:static` | no server code or host config files, directory routes, every URL under the base path, engine licenses shipped, workflows manual-only |
| `pnpm check:secrets` | fails on tracked `.env` files and token-like strings |
| `pnpm package:teams` | substitutes `entraAppId` into the manifest, runs `atk validate` and `atk package`, builds `teams-app/build/appPackage.zip` |
| `pnpm verify` | build, limits, static, tests, package, secrets |
| `pnpm verify:site` | `verify` without `package:teams` (used by the Pages workflow) |
| `pnpm check:live [url]` | after deploy: live routes and no `X-Frame-Options` on the GitHub Pages site |

Deployment is the manual GitHub Actions workflow `.github/workflows/pages.yml`; see `docs/github-pages.md`.

## Engine acquisition (clean checkout)

The release zip and the extracted engine are gitignored; the main `*_bg.wasm` is 111 MiB, over GitHub's 100 MB git file limit, so it is never committed. `pnpm fetch:engine` (locally and in CI) downloads the pinned release and verifies it before the build. `pnpm build` (via `scripts/assemble.mjs`) fails closed if the engine is incomplete: every local file `index.html` references must exist in `dist/pdfcraft/<version>/`, stay inside that directory, be non-empty, match its SRI hash where one is given, and wasm files must start with the `\0asm` magic. Nothing is faked.

`node scripts/test-assemble-guard.mjs` verifies the fail-closed behaviour (missing, empty, non-wasm and tampered files) in a temp directory without touching `dist/`.
