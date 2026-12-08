# Hosting on GitHub Pages

The app is a static site served by GitHub Pages from the public repository `simardwtf/teams-pdfcraft`:

| | |
|---|---|
| Origin | `https://simardwtf.github.io` |
| Base path | `/teams-pdfcraft/` (Vite `base`; every route and asset is under it) |
| Landing page | `https://simardwtf.github.io/teams-pdfcraft/` |
| Personal tab | `https://simardwtf.github.io/teams-pdfcraft/tab/` |
| Channel tab config | `https://simardwtf.github.io/teams-pdfcraft/config/` (saves `tab/?mode=channel`) |
| Fallback sign-in | `.../auth-start/`, `.../auth-end/` |
| Public pages | `.../privacy/`, `.../terms/`, `.../support/` |
| Engine | `.../pdfcraft/<version>/` (unmodified PdfCraft release, same origin) |
| NAA redirect URI | `brk-multihub://simardwtf.github.io` (bare origin, no path) |

Pages are directory indexes (`<route>/index.html`), so URLs end with `/`. Hosting is free and the project is noncommercial.

## What stays the same

- No backend: GitHub serves static files only. No server code, no secrets, no OBO. PDF bytes travel only between the browser and Microsoft (Graph and its download URLs); GitHub only serves the app's own files.
- The PdfCraft engine is downloaded from the official `storytold/pdfcraft` release at build time and verified against the pinned SHA256; it is never committed (the main wasm is 111.2 MiB, above GitHub's 100 MB git file limit). GitHub Pages documents no per-file size limit for published sites, only a 1 GB site limit; the whole site is about 127 MiB.

## One-time setup (repository owner)

1. Repository Settings > Pages > Build and deployment > Source: **GitHub Actions**.
2. Put the real Entra client id in `project.config.json` (`entraAppId`); the deploy refuses the all-zero placeholder (`pnpm check:config`).
3. Actions > "Deploy to GitHub Pages (manual)" (`.github/workflows/pages.yml`) > Run workflow. It runs only on manual dispatch: `check:config`, `verify:site` (build, size, static-hosting, tests, secret scan), then `actions/upload-pages-artifact` and `actions/deploy-pages` (environment `github-pages`). Actions are pinned by commit SHA.
4. After the deploy: `pnpm check:live https://simardwtf.github.io/teams-pdfcraft/` checks the live routes and that no `X-Frame-Options` header blocks the Teams iframe.

## Headers: what GitHub Pages cannot do

GitHub Pages does not support custom response headers. Consequences, accepted for this host:

- **No `Content-Security-Policy: frame-ancestors`.** The site can be framed by any origin, not only Teams and Microsoft 365. Mitigations: the tab only works after `app.initialize()` succeeds with a Teams host and shows "This page runs inside Microsoft Teams" otherwise; sign-in goes through Microsoft Entra in a Microsoft-owned window or the NAA broker; nothing in the tab acts on a file without an explicit user action. A `<meta>` CSP cannot carry `frame-ancestors` (browsers ignore it there).
- **No `X-Frame-Options`** is sent by GitHub, which is what Teams needs. Do not add one.
- **No COOP/COEP.** None are needed: the engine runs single-threaded (see `docs/pdfcraft-embedding.md`).
- **Caching is GitHub's default** (`Cache-Control: max-age=600`); hashed `/assets/*` and the versioned engine path still change name when their content changes.
- `.wasm` must be served as `application/wasm`; check with `curl -sI https://simardwtf.github.io/teams-pdfcraft/pdfcraft/<version>/<file>_bg.wasm` after the first deploy.

## Origin sharing

`simardwtf.github.io` is shared by every GitHub Pages project of the `simardwtf` account. Pages of other projects on that account run in the same origin as this app (same `localStorage`, and the `brk-multihub://simardwtf.github.io` redirect covers them). Only publish trusted projects on this account, or move the app to a custom domain (which also changes `validDomains`, the manifest URLs and the Entra redirect URIs).

## Store implications

See `docs/store-submission.md`: the Teams Store requires terms of use "hosted on your own domain" and domains under the publisher's control, which a `github.io` subdomain may not satisfy. A custom domain owned by the publisher removes that risk.
