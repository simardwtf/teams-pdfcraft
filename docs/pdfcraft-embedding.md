# PdfCraft embedding: Phase 0 findings

Pinned: PdfCraft 0.23.2, zip SHA256 `b5e754838b000e4ad1633cfe9f73b268a3a1dc905ffcfbfdbadd530c9358dedb` (matches SHA256SUMS.txt). Extracted to `vendor/pdfcraft/web/pdfcraft-web-0.23.2/` (40 files, 132,668,647 bytes; full list in `vendor/pdfcraft/INVENTORY.txt`).
Method: static reading only (HOSTING.md, index.html, JS glue, strings/sections of the wasm). Nothing downloaded was executed, so runtime behaviour of items b to d is not confirmed.

**Result (2026-12-07): STOP. `pdfcraft-web-4f567adfec4b02d7_bg.wasm` is 116,594,438 bytes, over the 25 MiB Cloudflare Pages Free file limit.** **Superseded 2026-12-08:** the app moved to GitHub Pages (no per-file limit, 1 GB site limit), which serves the unmodified release under `/teams-pdfcraft/pdfcraft/0.23.2/`; see `docs/github-pages.md` and `BLOCKERS.md`.

| Item | Answer | Evidence | Planned approach |
|---|---|---|---|
| a. Host-page API | **Yes** | `HOSTING.md` sections "Embedding in a page (iframe)" and "Same-document host mode": `?host=parent` iframe mode (same-origin parent only, postMessage messages `ready`, `open`, `save`, `dirty`, `failed`, shared `craft-web-host` contract), and `data-host="page"` canvas mode with CustomEvents `pdfcraft:ready/open/save/dirty/failed`. Glue `pdfcraft-web-4f567adfec4b02d7.js` imports `postMessage` (4 variants), `new CustomEvent`, `window.parent`; wasm contains the strings `?host=parent` and `data-host`. | Use the built-in iframe `?host=parent` mode (same-origin iframe at `/pdfcraft/<version>/?host=parent`), no custom bridge, no second save path. Exact message field names to be confirmed from the craft-web-host README before Phase 4. |
| b. Open from bytes | **Yes** | HOSTING.md: open message / `pdfcraft:open` with `detail: { name, bytes }`, bytes as ArrayBuffer or Uint8Array; host open limit 512 MiB; name cut to 255 chars. | Shell posts `{type:"open", name, bytes}` per the upstream contract (transfer the buffer). Shell applies its own 100 MiB cap and `%PDF-` check. |
| c. Get edited bytes out | **Yes** | HOSTING.md: `save` message / `pdfcraft:save` with `{ name, saveAs, bytes }`, bytes is an ArrayBuffer; "Saves are not downloads in this mode". wasm string: "?host=parent needs a framing page on the same origin; saves download instead". | Shell listens for the save message (origin and `event.source` checked) and uploads those bytes to Graph as the new `_signed` file. |
| d. Visual fill and sign | **Likely yes, unverified at runtime** | wasm strings: "Add signature", "Add initials", "Signature", "Initials", "signature.png", many "Fill & Sign" strings (including "Fill & Sign text is Western European only"). README lists forms/signature fields and "basic digital signatures". Whether a placed image/drawn/typed signature is flattened into the saved PDF could not be confirmed statically. | Verify with a manual run once the size blocker is resolved. If it cannot place and save a visual signature, that is a second stop condition. |
| e. SharedArrayBuffer / Atomics / threads | **No** | wasm memory section is `min=453 pages, flag 0x00` (not shared, so no wasm threads); glue has no `SharedArrayBuffer`, `Atomics` or `crossOriginIsolated`; HOSTING.md: "PdfCraft doesn't use SharedArrayBuffer ... doesn't need COEP". The "SharedArrayBuffer"/"Atomics" strings in the wasm are JS builtin names (embedded script engine for forms), not use. OCR uses ordinary Web Workers (no special headers). | No COOP/COEP needed. Do not copy upstream `_headers`/`.htaccess`, which set `Cross-Origin-Opener-Policy: same-origin` (spec forbids it). Upstream says COOP has no effect inside an iframe; still omit it. |

## Size-optimized rebuild attempt (2026-12-07)

Authorized by the user. Source: `https://github.com/storytold/pdfcraft` tag v0.23.2, commit `1955e5635f37405e001a086eb00f06762d3296a7`, cloned shallow into a temporary directory outside the repo (no source or brand assets copied here). Build: `cargo build --release --target wasm32-unknown-unknown -p pdfcraft-web --locked`, with the repo's own `.cargo/config.toml` (`+simd128`), `wasm-bindgen` 0.2.129 (matches Cargo.lock) with `--target web`, Binaryen `version_134.a` `wasm-opt -Oz --converge`. Profile changes were environment overrides only (`CARGO_PROFILE_RELEASE_OPT_LEVEL=z`, `LTO=fat`, `PANIC=abort`, `CODEGEN_UNITS=1`); no source file was edited.

| Build | Final wasm | MiB |
|---|---|---|
| upstream release | 116,594,438 | 111.19 |
| opt-level z, fat LTO, panic abort, wasm-opt -Oz (stable 1.100) | 47,680,648 (sha256 `0e47646eb7860a570b6119f61573adbdd93f59d6ccdd86abc144706acddcc787`) | 45.47 |
| nightly 1.102, build-std, immediate-abort, no location detail, no Debug fmt | 45,838,038 (sha256 `3ae60e5a590b31764bb3898cd7a8e565fd42bb25db51615fe5a66ab7ba52d918`) | 43.71 |

Baseline build for the first measurement (release profile as shipped) was 152 MB before `wasm-opt`. In the 47.7 MB build: code 35.7 MB, data 11.7 MB. Details and why a further cut needs a source fork are in `BLOCKERS.md`. The smaller artifacts are **not** vendored: none is under 25 MiB, so `vendor/pdfcraft/build/` is intentionally absent and the Phase 0 stop condition stands.

### Verified from source (item d, was unverified)

Visual signing exists and is flattened by the engine, in the native-embed path:
- Placing: `crates/engine/src/commands.rs` commands `sign.fill.signature` / `sign.fill.initials` / `sign.fill.text` / date/check/cross/dot/line; signature graphics from `crates/engine/src/fill_sign.rs` (typed script font), `signature_image.rs` (image) and `signature_scan.rs`; drawn signatures through the Fill & Sign panel (`crates/ui-egui/src/tools/sign_ui/`). Each mark is an annotation with `fill_sign = true`.
- Flatten: `Edit::FlattenFillSign` (`crates/engine/src/edit.rs`, "Bake Fill & Sign text, marks and signatures into the page") applied by `PdfCraftApp::flatten_fill_sign_in` (`crates/ui-egui/src/editing/save.rs`). On Save, a placed signature triggers the "Lock signatures" question (`ask_lock`, `answer_lock_signatures`); the preference `flatten_fill_sign_on_save` (default `false`, Preferences ▸ Fill & Sign ▸ "Flatten Fill & Sign when saving") flattens on every save. Not offered for digitally signed documents. Engine tests: `crates/engine/src/tests.rs::flattening_fill_and_sign_*`.
- Save in the web build: `start_save` (wasm32) calls `save_to_host`, which posts `pdfcraft:save` with the document bytes to the framing page when connected via `?host=parent`; otherwise it falls back to a browser download. So the shell's "save" is the upstream message, and no second save path is needed. The shell must make sure the signature is flattened (the user answers "Lock"/turns on the preference) before it uploads; unflattened Fill & Sign marks are saved as removable annotations.

### Exact host protocol (upstream `craft-web-host` 0.1.0, `?host=parent`, same-origin iframe)

Host to app: `{type:"pdfcraft:open", name, bytes:ArrayBuffer}` (transfer; host open limit 512 MiB, name cut to 255), `{type:"pdfcraft:host", version, handoff?}`, `{type:"pdfcraft:saved", id}`. App to host: `{type:"pdfcraft:ready", version:"1", appVersion}`, `{type:"pdfcraft:save", name, bytes, id?, saveAs?}`, `{type:"pdfcraft:dirty", dirty}`, `{type:"pdfcraft:failed", error, id?}`, `{type:"pdfcraft:handoff", ...}`. Only the same-origin parent window is heard and answered. The shell must accept messages only from `event.origin === location.origin` and `event.source === iframe.contentWindow`.

## Decision
a, b, c exist, so no bridge would be needed and no wasm change. d is verified from source. e is no. The 25 MiB Cloudflare Pages Free stop (no rebuild got under it) is superseded by GitHub Pages hosting; the unmodified upstream release is served.

## Other notes
- `index.html` is a module script that loads `./pdfcraft-web-<hash>.js` and `./..._bg.wasm` with relative URLs, so a versioned path `/pdfcraft/0.23.2/` works. It carries SRI hashes; any edit to those files breaks them.
- OCR models (`models/`, 12 MB, CC-BY-SA-4.0) and OCR worker are lazy-loaded and each under 25 MiB. They add attribution obligations (`models/ATTRIBUTION.txt`).
- `ATTRIBUTION.md`, `NOTICE`, `LICENSE-MIT`, `LICENSE-APACHE`, `licenses/` are kept with the build. No ArtCraft brand assets were copied by us (the zip's README references upstream images only by URL).
- Release GPG signature (`SHA256SUMS.txt.asc`) was not verified.
