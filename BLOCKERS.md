# BLOCKERS

## Phase 0 stop condition: PdfCraft engine wasm exceeds 25 MiB (Cloudflare Pages Free); size-optimized rebuild attempted and failed

- `pdfcraft-web-0.23.2.zip` SHA256 `b5e754838b000e4ad1633cfe9f73b268a3a1dc905ffcfbfdbadd530c9358dedb` (verified against release SHA256SUMS.txt).
- Upstream release file `pdfcraft-web-4f567adfec4b02d7_bg.wasm` is **116,594,438 bytes (111.19 MiB)**; limit is 26,214,400 bytes (25 MiB). Pages enforces it on the file as uploaded, so compression does not help. Release HOSTING.md claims "about 13 MB"; the actual artifact does not match.
- **Rebuild from source (tag v0.23.2, commit `1955e5635f37405e001a086eb00f06762d3296a7`) with no source changes, only build flags, results (wasm-bindgen 0.2.129 `--target web`, then Binaryen version_134 `wasm-opt -Oz --converge`, names stripped):**

  | Build | Final `_bg.wasm` | MiB | vs 25 MiB |
  |---|---|---|---|
  | upstream release (thin LTO, opt-level 3 per release profile, wasm-opt z) | 116,594,438 | 111.2 | 4.45x |
  | stable 1.100, `opt-level=z`, fat LTO, `panic=abort`, codegen-units=1, wasm-opt -Oz | 47,680,648 | 45.47 | 1.82x |
  | nightly 1.102 + `-Zbuild-std=std,panic_abort`, `-Cpanic=immediate-abort`, `-Zlocation-detail=none`, `-Zfmt-debug=none`, same opt/LTO, wasm-opt -Oz | 45,838,038 | 43.71 | 1.75x |

  Extra binaryen passes (`--merge-similar-functions`, dedupe, remove-unused) gave 0 further bytes.
- Why it stops there: in the 47.7 MB build, code is 35.7 MB and data is 11.7 MB (13,797 small `.rodata` segments: Unicode/ICU tables, font and glyph data, UI icons, shaders; no single removable blob, the largest is 1.7 MB). Per-crate size shows the UI framework dominates (`craft_ui_contract` generic monomorphizations alone 11.4 MB of 41 MB code, then `core`, `pdfcraft_ui_egui`, egui/wgpu/naga). Every optional engine feature together (JS engine boa, OCR rten, docx/pptx/rtf export, xfa, sign, print, preflight, redact, tiff/exr/webp, a11y, optimize) is only about 5.9 MB of the pre-opt size. Dropping all of them would still leave roughly 40 MB, and they sit behind unconditional dependencies in the engine and UI crates, so removing them needs a source fork of a very large codebase, not a bounded build change. The wasm cannot reach 25 MiB without such a fork.
- Per the hard rules there is no workaround: no splitting the wasm, no external hosting, no R2/CDN, no Worker. `vendor/pdfcraft/build/` was deliberately **not** created, because no compliant engine exists. The 111 MB upstream wasm also cannot be pushed to a normal GitHub repo; `vendor/pdfcraft/.gitignore` excludes it and the zip.
- Other release files are fine (next largest: `models/text-recognition.onnx` 9.7 MB).

Options for the operator (not done): (1) accept a source fork of PdfCraft that removes most of the engine and UI features (needs a time budget well beyond a build-flag change; no guarantee of reaching 25 MiB), (2) host the engine on a platform with a larger per-file limit (needs a spec change: the Pages 25 MiB rule and the "no other server" rule), (3) use a different PDF engine that fits (spec change), or (4) wait for an upstream release that is smaller.

Secondary note (not a blocker): upstream `_headers` and `.htaccess` send `Cross-Origin-Opener-Policy: same-origin`; the spec forbids COOP on this site, so do not copy those header files.
