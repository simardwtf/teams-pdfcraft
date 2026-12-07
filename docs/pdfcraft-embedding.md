# PdfCraft embedding: Phase 0 findings

Pinned: PdfCraft 0.23.2, zip SHA256 `b5e754838b000e4ad1633cfe9f73b268a3a1dc905ffcfbfdbadd530c9358dedb` (matches SHA256SUMS.txt). Extracted to `vendor/pdfcraft/web/pdfcraft-web-0.23.2/` (40 files, 132,668,647 bytes; full list in `vendor/pdfcraft/INVENTORY.txt`).
Method: static reading only (HOSTING.md, index.html, JS glue, strings/sections of the wasm). Nothing downloaded was executed, so runtime behaviour of items b to d is not confirmed.

**Result: STOP. `pdfcraft-web-4f567adfec4b02d7_bg.wasm` is 116,594,438 bytes, over the 25 MiB Cloudflare Pages Free file limit. See `BLOCKERS.md`.** The findings below are recorded for when that is resolved.

| Item | Answer | Evidence | Planned approach |
|---|---|---|---|
| a. Host-page API | **Yes** | `HOSTING.md` sections "Embedding in a page (iframe)" and "Same-document host mode": `?host=parent` iframe mode (same-origin parent only, postMessage messages `ready`, `open`, `save`, `dirty`, `failed`, shared `craft-web-host` contract), and `data-host="page"` canvas mode with CustomEvents `pdfcraft:ready/open/save/dirty/failed`. Glue `pdfcraft-web-4f567adfec4b02d7.js` imports `postMessage` (4 variants), `new CustomEvent`, `window.parent`; wasm contains the strings `?host=parent` and `data-host`. | Use the built-in iframe `?host=parent` mode (same-origin iframe at `/pdfcraft/<version>/?host=parent`), no custom bridge, no second save path. Exact message field names to be confirmed from the craft-web-host README before Phase 4. |
| b. Open from bytes | **Yes** | HOSTING.md: open message / `pdfcraft:open` with `detail: { name, bytes }`, bytes as ArrayBuffer or Uint8Array; host open limit 512 MiB; name cut to 255 chars. | Shell posts `{type:"open", name, bytes}` per the upstream contract (transfer the buffer). Shell applies its own 100 MiB cap and `%PDF-` check. |
| c. Get edited bytes out | **Yes** | HOSTING.md: `save` message / `pdfcraft:save` with `{ name, saveAs, bytes }`, bytes is an ArrayBuffer; "Saves are not downloads in this mode". wasm string: "?host=parent needs a framing page on the same origin; saves download instead". | Shell listens for the save message (origin and `event.source` checked) and uploads those bytes to Graph as the new `_signed` file. |
| d. Visual fill and sign | **Likely yes, unverified at runtime** | wasm strings: "Add signature", "Add initials", "Signature", "Initials", "signature.png", many "Fill & Sign" strings (including "Fill & Sign text is Western European only"). README lists forms/signature fields and "basic digital signatures". Whether a placed image/drawn/typed signature is flattened into the saved PDF could not be confirmed statically. | Verify with a manual run once the size blocker is resolved. If it cannot place and save a visual signature, that is a second stop condition. |
| e. SharedArrayBuffer / Atomics / threads | **No** | wasm memory section is `min=453 pages, flag 0x00` (not shared, so no wasm threads); glue has no `SharedArrayBuffer`, `Atomics` or `crossOriginIsolated`; HOSTING.md: "PdfCraft doesn't use SharedArrayBuffer ... doesn't need COEP". The "SharedArrayBuffer"/"Atomics" strings in the wasm are JS builtin names (embedded script engine for forms), not use. OCR uses ordinary Web Workers (no special headers). | No COOP/COEP needed. Do not copy upstream `_headers`/`.htaccess`, which set `Cross-Origin-Opener-Policy: same-origin` (spec forbids it). Upstream says COOP has no effect inside an iframe; still omit it. |

## Decision
a, b, c exist, so no bridge would be needed and no wasm change. But the 25 MiB file limit is hit by the main wasm (116.6 MB), so the build cannot be deployed to Cloudflare Pages Free. No workaround attempted. Phase 0 ends here with `BLOCKERS.md`.

## Other notes
- `index.html` is a module script that loads `./pdfcraft-web-<hash>.js` and `./..._bg.wasm` with relative URLs, so a versioned path `/pdfcraft/0.23.2/` works. It carries SRI hashes; any edit to those files breaks them.
- OCR models (`models/`, 12 MB, CC-BY-SA-4.0) and OCR worker are lazy-loaded and each under 25 MiB. They add attribution obligations (`models/ATTRIBUTION.txt`).
- `ATTRIBUTION.md`, `NOTICE`, `LICENSE-MIT`, `LICENSE-APACHE`, `licenses/` are kept with the build. No ArtCraft brand assets were copied by us (the zip's README references upstream images only by URL).
- Release GPG signature (`SHA256SUMS.txt.asc`) was not verified.
