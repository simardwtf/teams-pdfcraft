# Cloudflare Pages (Free, static only)

The site is static files only. There is no Worker, no Pages Function, no `_worker.js`, no `functions/` directory and no secrets in the app. `scripts/check-no-functions.mjs` enforces this. Free plan limits: 25 MiB per file and 20,000 files per deployment (`scripts/check-deploy-limits.mjs`).

Edit `project.config.json` (`publicHost`, `pagesProject`, `entraAppId`) first; `pnpm check:config` must pass before deploying.

## 1. Create the Pages project once

```powershell
pnpm exec wrangler login        # or set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in your shell
pnpm exec wrangler pages project create teams-pdfcraft --production-branch main
```

Use your own `pagesProject` name if you changed it.

## 2. Deploy (exactly once at the end)

`pnpm verify` then `pnpm deploy:once`. This runs the config guard, the limits guard, the no-functions guard and the header guard, then runs `pnpm exec wrangler pages deploy dist --project-name <pagesProject> --branch main` one time. If it fails, write the error in `BLOCKERS.md` and stop; do not retry in a loop.

## 3. Custom domain

In the Cloudflare dashboard: Workers & Pages, your project, Custom domains, add `publicHost`. If the zone is on Cloudflare, DNS is added for you; otherwise add the CNAME to `<pagesProject>.pages.dev` at your DNS provider. The `pages.dev` host is only for sideload testing until DNS works. Afterwards remove `<pagesProject>.pages.dev` from `validDomains` in the manifest and from the Entra redirect URIs (see `docs/entra.md`).

## 4. Headers

`public/_headers` is copied into the deploy output.

```
/*
  Content-Security-Policy: frame-ancestors 'self' https://teams.microsoft.com https://*.teams.microsoft.com https://*.cloud.microsoft https://*.office.com https://*.microsoft365.com https://outlook.office.com https://outlook.office365.com https://outlook-sdf.office.com https://outlook-sdf.office365.com https://*.skype.com
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
```

Sources and decisions:

- Microsoft Learn, "Requirements for building tabs" (tabs/how-to/tab-requirements) lists: all hosts `*.cloud.microsoft`; Teams `teams.microsoft.com`, `*.teams.microsoft.com`; Microsoft 365 app `*.microsoft365.com`, `*.office.com`; Outlook `outlook.office.com`, `outlook.office365.com`, `outlook-sdf.office.com`, `outlook-sdf.office365.com`. The spec's list lacked the last three Outlook hosts, so they were added. `https://*.skype.com` stays from the spec. `https://*.microsoft.com` is deliberately not used.
- `'self'` is added because PdfCraft runs in a same-origin iframe inside `/tab`; `frame-ancestors` is checked against every ancestor, so without `'self'` the browser blocks the engine frame.
- No `X-Frame-Options`, no `Cross-Origin-Opener-Policy`, no `Cross-Origin-Embedder-Policy` anywhere. Upstream PdfCraft ships `_headers` and `.htaccess` with COOP; the assembler never copies them.
- `/assets/*` and `/pdfcraft/*` are `public, max-age=31536000, immutable`; `/`, `/tab`, `/config`, `/auth-start`, `/auth-end` are `no-cache`. Pages serves `tab.html` at `/tab`.
- `.wasm` is served by Cloudflare as `application/wasm`; confirm with `pnpm check:live`.

## 5. Remove conflicting rules

In the dashboard, turn off any Transform Rule, managed header (for example a security-headers managed transform), or WAF/Bot rule that adds `X-Frame-Options: DENY` or a different `frame-ancestors`. Then check:

```powershell
curl.exe -I https://<publicHost>/tab
curl.exe -I https://<pagesProject>.pages.dev/tab
```

Expect `content-security-policy: frame-ancestors ...` with the Teams hosts, and no `x-frame-options`, no `cross-origin-opener-policy`, no `cross-origin-embedder-policy`. `pnpm check:live https://<publicHost>` automates this.

## 6. Optional GitHub Action

`.github/workflows/deploy.yml` runs on `workflow_dispatch` only (no push trigger). Add repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (Settings, Secrets and variables, Actions). Create the token at dash.cloudflare.com, My Profile, API Tokens, with only the permission Account: Cloudflare Pages: Edit. Never commit the token.
