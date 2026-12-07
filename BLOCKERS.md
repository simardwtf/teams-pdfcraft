# BLOCKERS

## Phase 0 stop condition: deploy file exceeds 25 MiB (Cloudflare Pages Free)

- `pdfcraft-web-0.23.2.zip` SHA256 `b5e754838b000e4ad1633cfe9f73b268a3a1dc905ffcfbfdbadd530c9358dedb` (verified against release SHA256SUMS.txt).
- Extracted file `pdfcraft-web-4f567adfec4b02d7_bg.wasm` is **116,594,438 bytes (111.19 MiB)**, limit is 26,214,400 bytes (25 MiB). It is 4.45x over.
- It is the app itself (wasm code section 88.4 MB, data section 27.9 MB, no large custom/debug section), not an optional asset. PdfCraft cannot start without it. Gzip level 6 gives about 36.9 MB, still over, and Pages enforces the limit on the file as uploaded.
- Release HOSTING.md claims "about 13 MB, or 5 MB with compression"; the actual v0.23.2 artifact does not match that.
- Per spec, no workaround (no splitting, no external hosting of the wasm, no R2/CDN, no Worker). The 100 MB figure also means the file could not be pushed to a normal GitHub repo; `vendor/pdfcraft/.gitignore` excludes it and the zip.
- Other files are fine (next largest: models/text-recognition.onnx 9.7 MB).

Options for the operator (not done): a rebuild from source with a smaller profile (the spec allows rebuilds only if every output stays under 25 MiB; unverified that this is achievable), an older/newer release whose wasm is <25 MiB, or a different host. Tools and build were not attempted in Phase 0.

Secondary note (not a blocker): upstream `_headers` and `.htaccess` send `Cross-Origin-Opener-Policy: same-origin`; the spec forbids COOP on this site, so do not copy those header files.
