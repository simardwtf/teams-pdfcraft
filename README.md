# teams-pdfcraft

A Microsoft Teams tab ("simardwtf PDF Sign") that hosts [PdfCraft](https://github.com/storytold/pdfcraft) as a static site on GitHub Pages. A signed-in user opens a PDF from their OneDrive or from the current channel's Files folder, views it, adds a visual signature inside PdfCraft, and the result is uploaded to the same folder as a new file named `<name>_signed.pdf` (then `_signed-2.pdf`, and so on). The original is never overwritten.

- Public repository: <https://github.com/simardwtf/teams-pdfcraft>
- Site: <https://simardwtf.github.io/teams-pdfcraft/> (landing), [privacy](https://simardwtf.github.io/teams-pdfcraft/privacy/), [terms](https://simardwtf.github.io/teams-pdfcraft/terms/), [support](https://simardwtf.github.io/teams-pdfcraft/support/)
- Teams Store: **not submitted, not listed.** See [docs/store-submission.md](docs/store-submission.md) and `BLOCKERS.md`.

## What it does not do

- No certificate signing: no PKCS#12/PFX, Windows certificate store, smart cards, long-term validation, or send-for-signature routing. Signatures are visual (drawn, typed or image) and made in PdfCraft.
- No overwriting: the source file is only read.
- No backend: GitHub Pages serves static files only (no server code, OBO or secrets). PDF bytes travel only between the browser and Microsoft.
- No group chat files, meeting surfaces, bots or message extensions. Personal and team (channel) scopes only; external members of shared channels are not supported.

## Pinned PdfCraft

| | |
|---|---|
| Version | 0.23.2 (unmodified upstream release) |
| Release zip SHA256 | `b5e754838b000e4ad1633cfe9f73b268a3a1dc905ffcfbfdbadd530c9358dedb` (verified against the release `SHA256SUMS.txt`) |
| Served at | `/teams-pdfcraft/pdfcraft/0.23.2/`, embedded same-origin with `?host=parent` |

The engine is downloaded from the official GitHub release and verified at build time (`pnpm fetch:engine`); it is not committed (its wasm is 111.2 MiB). Licenses (MIT OR Apache-2.0) ship next to it. Details: `vendor/pdfcraft/VERSION.txt`, [docs/pdfcraft-embedding.md](docs/pdfcraft-embedding.md).

## Layout

```
teams-app/        manifest.json (final public URLs), color.png, outline.png
web/              React + TypeScript + Fluent UI v9 tab (Vite), plus static landing/privacy/terms/support pages
vendor/pdfcraft/  pinned release metadata, licenses, bridge notes (engine fetched at build)
scripts/          bootstrap.ps1, fetch/assemble/package/check scripts
docs/             toolchain.md, pdfcraft-embedding.md, entra.md, github-pages.md, store-submission.md
project.config.json   entraAppId and hosting values (edit entraAppId)
```

Site layout under `https://simardwtf.github.io/teams-pdfcraft/`: `/` (landing), `tab/`, `config/`, `auth-start/`, `auth-end/`, `privacy/`, `terms/`, `support/`, `assets/*`, `pdfcraft/<version>/*`. Routes are directory indexes and end with `/`.

## Set up

1. Toolchain: see [docs/toolchain.md](docs/toolchain.md). On Windows run `powershell -ExecutionPolicy Bypass -File scripts\bootstrap.ps1` (safe to repeat).
2. `pnpm install --frozen-lockfile`, `pnpm fetch:engine`, then `pnpm verify` (build, size limit, static-hosting checks, tests, package, secret scan).
3. Entra registration (multitenant, NAA, no secret): [docs/entra.md](docs/entra.md). Put the client id in `project.config.json` `entraAppId`. Until then it stays all zeros and the deploy refuses to run (`pnpm check:config`).
4. GitHub Pages (Source: GitHub Actions, manual workflow, header limits): [docs/github-pages.md](docs/github-pages.md). Then `pnpm check:live https://simardwtf.github.io/teams-pdfcraft/`.

Manifest schema: `manifestVersion` 1.31 in `teams-app/manifest.json`, with `supportsChannelFeatures: "tier1"`, validated by `atk validate` as part of `pnpm package:teams`. `atk` is the Microsoft 365 Agents Toolkit CLI and is used only to validate and package. `pnpm package:teams` writes `teams-app/build/appPackage.zip` (manifest.json, color.png, outline.png) and substitutes only `entraAppId`.

## Install in a tenant (custom app upload)

Until the app is listed in the Teams Store, a tenant installs it as a custom app: Teams > Apps > Manage your apps > Upload an app > Upload a custom app > `appPackage.zip` (or an administrator uploads it in the Teams admin center). Custom app upload must be allowed by the tenant's app setup policy. Each tenant grants consent to the delegated Graph permissions (see [docs/entra.md](docs/entra.md)).

## Manual test

1. Upload the package and open the personal tab. Sign in or consent.
2. Open a small OneDrive PDF and check that it renders.
3. Note the original's eTag and lastModifiedDateTime (debug panel or the console).
4. Add a visual signature in PdfCraft and save.
5. Check that `<name>_signed.pdf` appears in the same folder and the webUrl link opens it with the signature.
6. Save again and check that `<name>_signed-2.pdf` is created.
7. Check that the original's eTag, size and lastModifiedDateTime have not changed.
8. Add the tab to a standard channel and repeat steps 2 to 7 with a file from the channel's Files folder; repeat in a private and a shared channel.
9. Repeat from a second tenant to confirm multitenant sign-in and consent.

## Notes

- The Recent list uses `GET /me/drive/recent`. If Microsoft retires or errors on that endpoint, the tab hides Recent and keeps search.
- Local dev serves `https://localhost:53000/teams-pdfcraft/` (`pnpm --filter web dev`).
- Never commit `.env` files or Entra secrets (the app has none). `pnpm check:secrets` scans for them.
- GitHub Pages cannot send custom headers, so there is no CSP `frame-ancestors`; see [docs/github-pages.md](docs/github-pages.md).

## Implementation deviation: how the original PDF is downloaded

The spec says to `GET /drives/{driveId}/items/{itemId}/content` with the bearer token. Microsoft's documentation for that call ([Download driveItem content](https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0)) says not to call it with an `Authorization` header from browser JavaScript: the call answers with a `302` redirect, and sending the header makes the cross-origin request preflighted and fail.

So the tab does this instead:

1. It reads the item's metadata from Graph with the bearer token and takes `@microsoft.graph.downloadUrl`.
2. It downloads the bytes directly from that pre-authenticated URL over HTTPS, without an `Authorization` header.

That URL points to the same Microsoft storage destination that `/content` would redirect to. The bytes still go only between the browser and Microsoft; no third-party service and no backend is involved. Everything else (the Graph upload session, the `_signed` naming, the never-write-to-the-source rule) is as specified.
