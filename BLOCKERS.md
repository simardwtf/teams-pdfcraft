# BLOCKERS

## Open: publication prerequisites (owner action required)

Nothing below can be done from this repository; none of it has been done. The Teams Store submission is **blocked** until all are resolved. Details and sources: `docs/store-submission.md`.

1. **Entra app registration.** No verified client id exists. `project.config.json` `entraAppId` and the manifest `webApplicationInfo.id` stay `00000000-0000-0000-0000-000000000000`; `pnpm check:config` and the Pages workflow refuse to deploy with it. Register as multitenant per `docs/entra.md`.
2. **Publisher identity.** No legal publisher name (person or entity) is verified. The manifest and pages use only the GitHub account name `simardwtf`, which must also equal the Partner Center publisher display name. The privacy policy and terms do not name a legal owner or governing law.
3. **Contact information.** The Store requires contact details in the privacy policy and support contact reachable without sign-in. The only published channel is GitHub Issues on this repository, which needs a GitHub sign-in. A publisher email or no-sign-in contact form is missing.
4. **Own domain.** The Store requires terms of use "hosted on your own domain" and app domains under the publisher's control. `simardwtf.github.io` is account-controlled but not a publisher-owned domain; a validator may reject it. A custom domain would require updating the manifest URLs, `validDomains`, the `brk-multihub://` redirect and the Entra redirect URIs together.
5. **Publisher verification** (Entra, needs a Microsoft AI Cloud Partner Program ID) and **publisher attestation** (after listing): not started.
6. **Partner Center** account, Store/marketplace terms acceptance: owner only, not done.
7. **Validation evidence:** test tenant and accounts, test notes, demo video, real screenshots in Teams chrome, Teams app validation tool report, mobile and private/shared channel testing: none exist yet.
8. **Repository license:** the repository has no `LICENSE` file for its own code. PdfCraft's licenses ship with the engine. The owner should choose a license for the public repository.

## Superseded: PdfCraft engine wasm exceeds 25 MiB (Cloudflare Pages Free)

Superseded on 2026-12-08 by the move to GitHub Pages (approved by the owner, together with the public repository). GitHub Pages documents no per-file size limit for a published site, only a 1 GB site limit (this site is about 127 MiB). The unmodified upstream wasm is served; it is downloaded from the official release and verified at build time and never committed (it exceeds GitHub's 100 MB git file limit). Original findings, kept for the record:

- `pdfcraft-web-0.23.2.zip` SHA256 `b5e754838b000e4ad1633cfe9f73b268a3a1dc905ffcfbfdbadd530c9358dedb` (verified against release SHA256SUMS.txt).
- Upstream release file `pdfcraft-web-4f567adfec4b02d7_bg.wasm` is **116,594,438 bytes (111.19 MiB)**; the Cloudflare Pages Free limit was 26,214,400 bytes (25 MiB) per file. Release HOSTING.md claims "about 13 MB"; the actual artifact does not match.
- Rebuilds from source (tag v0.23.2, commit `1955e5635f37405e001a086eb00f06762d3296a7`, build flags only, wasm-bindgen 0.2.129 `--target web`, Binaryen version_134 `wasm-opt -Oz --converge`):

  | Build | Final `_bg.wasm` | MiB | vs 25 MiB |
  |---|---|---|---|
  | upstream release (thin LTO, opt-level 3, wasm-opt z) | 116,594,438 | 111.2 | 4.45x |
  | stable 1.100, `opt-level=z`, fat LTO, `panic=abort`, codegen-units=1, wasm-opt -Oz | 47,680,648 | 45.47 | 1.82x |
  | nightly 1.102 + `-Zbuild-std=std,panic_abort`, `-Cpanic=immediate-abort`, `-Zlocation-detail=none`, `-Zfmt-debug=none`, wasm-opt -Oz | 45,838,038 | 43.71 | 1.75x |

- Code dominated by the UI framework (`craft_ui_contract` monomorphizations 11.4 MB of 41 MB code); all optional engine features together were about 5.9 MB, so no build-flag-only change could reach 25 MiB.

Secondary note (still applies): upstream `_headers` and `.htaccess` send `Cross-Origin-Opener-Policy: same-origin`; do not copy them (GitHub Pages ignores them anyway, and COOP would break the Teams iframe).
