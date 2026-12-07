# teams-pdfcraft

A Microsoft Teams tab that hosts [PdfCraft](https://github.com/storytold/pdfcraft) on Cloudflare Pages Free. A signed-in user opens a PDF from their OneDrive or from the current channel's Files folder, views it, adds a visual signature inside PdfCraft, and the result is uploaded to the same folder as a new file named `<name>_signed.pdf` (then `_signed-2.pdf`, and so on). The original is never overwritten.

Private repository: <https://github.com/simardwtf/teams-pdfcraft>. Do not make it public; do not enable GitHub Pages.

## What it does not do

- No certificate signing: no PKCS#12/PFX, Windows certificate store, smart cards, long-term validation, or send-for-signature routing. Signatures are visual (drawn, typed or image) and made in PdfCraft.
- No overwriting: the source file is only read.
- No backend: Cloudflare serves static files only (no Worker, Pages Function, OBO or secrets). PDF bytes travel only between the browser and Microsoft Graph.
- No group chat files, meeting surfaces, bots or message extensions. Personal and team (channel) scopes only.

## Status

See `BLOCKERS.md` before deploying. The unmodified PdfCraft v0.23.2 wasm is 111 MiB, over Cloudflare Pages' 25 MiB per-file limit, and `pnpm check:limits` fails until the engine in `vendor/pdfcraft/build/` is under it. Phase 0 findings are in `docs/pdfcraft-embedding.md`.

## Pinned PdfCraft

| | |
|---|---|
| Version | 0.23.2 |
| Release zip SHA256 | `b5e754838b000e4ad1633cfe9f73b268a3a1dc905ffcfbfdbadd530c9358dedb` (verified against the release `SHA256SUMS.txt`) |
| Served at | `/pdfcraft/0.23.2/` (immutable cache), embedded same-origin with `?host=parent` |

Details and licenses (MIT OR Apache-2.0) are in `vendor/pdfcraft/VERSION.txt` and next to the vendored build.

## Layout

```
teams-app/        manifest.json, color.png, outline.png
web/              React + TypeScript + Fluent UI v9 tab (Vite)
vendor/pdfcraft/  pinned release, licenses, size-optimised build
public/           _headers, _redirects
scripts/          bootstrap.ps1, check-*.mjs, assemble.mjs, package-teams.mjs, deploy.mjs
docs/             toolchain.md, pdfcraft-embedding.md, entra.md, cloudflare.md
project.config.json   publicHost, pagesProject, entraAppId  (edit these)
```

Single-origin output (`dist/`): `/tab`, `/config`, `/auth-start`, `/auth-end`, `/assets/*` and `/pdfcraft/<version>/*`.

## Set up

1. Edit `project.config.json`: `publicHost` (default placeholder `pdf.votredomaine.com`), `pagesProject` (`teams-pdfcraft`), `entraAppId` (all zeros until you register the app). Phases up to build and package work with placeholders; `pnpm check:config` fails until they are real, and the deploy refuses to run.
2. Toolchain: see [docs/toolchain.md](docs/toolchain.md). On Windows run `powershell -ExecutionPolicy Bypass -File scripts\bootstrap.ps1` (safe to repeat).
3. `pnpm install --frozen-lockfile`, then `pnpm verify` (build, 25 MiB / 20,000 file limits, no-functions, tests, package, secret scan).
4. Entra registration: [docs/entra.md](docs/entra.md).
5. Cloudflare project, custom domain and header checks: [docs/cloudflare.md](docs/cloudflare.md).
6. `pnpm deploy:once` (one production deploy), then `pnpm check:live`.

Manifest schema: `manifestVersion` in `teams-app/manifest.json` (currently 1.31, validated by `atk validate` as part of `pnpm package:teams`). `atk` is the Microsoft 365 Agents Toolkit CLI and is used only to validate and package.

`pnpm package:teams` writes `teams-app/build/appPackage.zip` (manifest.json, color.png, outline.png), with your config values substituted.

## Sideload

Teams > Apps > Manage your apps > Upload an app > Upload a custom app > `appPackage.zip`. Custom app upload must be allowed by the tenant's Teams app setup policy. The app is sideloaded; it is not published to AppSource.

After the custom domain is live, remove the `<pagesProject>.pages.dev` host from `validDomains` in `teams-app/manifest.json` and from the Entra redirect URIs, rebuild the package and upload it again.

## Manual test

1. Sideload and open the personal tab. Sign in or consent.
2. Open a small OneDrive PDF and check that it renders.
3. Note the original's eTag and lastModifiedDateTime (debug panel or the console).
4. Add a visual signature in PdfCraft and save.
5. Check that `<name>_signed.pdf` appears in the same folder and the webUrl link opens it with the signature.
6. Save again and check that `<name>_signed-2.pdf` is created.
7. Check that the original's eTag, size and lastModifiedDateTime have not changed.
8. Add the tab to a channel and repeat steps 2 to 7 with a file from the channel's Files folder.

## Notes

- The Recent list uses `GET /me/drive/recent`. If Microsoft retires or errors on that endpoint, the tab hides Recent and keeps search.
- Local dev serves `https://localhost:53000` (`pnpm --filter web dev`).
- Never commit `.env` files, Cloudflare tokens or Entra secrets. `pnpm check:secrets` scans for them.

## Implementation deviation: how the original PDF is downloaded

The spec says to `GET /drives/{driveId}/items/{itemId}/content` with the bearer token. Microsoft's documentation for that call ([Download driveItem content](https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0)) says not to call it with an `Authorization` header from browser JavaScript: the call answers with a `302` redirect, and sending the header makes the cross-origin request preflighted and fail.

So the tab does this instead:

1. It reads the item's metadata from Graph with the bearer token and takes `@microsoft.graph.downloadUrl`.
2. It downloads the bytes directly from that pre-authenticated URL over HTTPS, without an `Authorization` header.

That URL points to the same Microsoft storage destination that `/content` would redirect to. The bytes still go only between the browser and Microsoft; no third-party service and no backend is involved. Everything else (the Graph upload session, the `_signed` naming, the never-write-to-the-source rule) is as specified.

## Known blocker (not resolved)

The PdfCraft engine blocker in `BLOCKERS.md` (wasm over the 25 MiB Cloudflare Pages Free file limit) is still open. Do not treat this repo as deployable until `pnpm check:limits` passes.
