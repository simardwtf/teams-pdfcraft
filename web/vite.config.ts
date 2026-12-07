/// <reference types="vitest/config" />
import { existsSync, readFileSync, statSync, createReadStream } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";

const webDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(webDir, "..");

/** Pages served at bare paths (/tab, /config, /auth-start, /auth-end). */
const PAGES = ["tab", "config", "auth-start", "auth-end"] as const;

const ZERO_GUID = "00000000-0000-0000-0000-000000000000";
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Entra client id: env ENTRA_APP_ID overrides project.config.json `entraAppId`. */
function readEntraAppId(): string {
  const fromEnv = process.env.ENTRA_APP_ID?.trim();
  let value = fromEnv;
  if (!value) {
    const configPath = join(repoRoot, "project.config.json");
    if (existsSync(configPath)) {
      const parsed: unknown = JSON.parse(readFileSync(configPath, "utf8"));
      if (parsed && typeof parsed === "object" && "entraAppId" in parsed && typeof parsed.entraAppId === "string") {
        value = parsed.entraAppId.trim();
      }
    }
  }
  value ||= ZERO_GUID;
  if (!GUID.test(value)) throw new Error(`ENTRA_APP_ID is not a GUID: ${value}`);
  return value;
}

/** PdfCraft version from vendor/pdfcraft/VERSION.txt line 1 ("PdfCraft version: X.Y.Z ..."). */
function readPdfCraftVersion(): string {
  const text = readFileSync(join(repoRoot, "vendor", "pdfcraft", "VERSION.txt"), "utf8");
  const version = /^PdfCraft version:\s*([0-9]+\.[0-9]+\.[0-9]+[0-9A-Za-z.+-]*)/.exec(text)?.[1];
  if (!version) throw new Error("vendor/pdfcraft/VERSION.txt: first line must be 'PdfCraft version: <x.y.z>'");
  return version;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".onnx": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8",
  ".toml": "text/plain; charset=utf-8",
};

/**
 * Dev only: serve the bare page paths like Cloudflare Pages does, and the vendored
 * engine at /pdfcraft/<version>/ from vendor/pdfcraft/web/pdfcraft-web-<version>/.
 */
function devRoutes(version: string): Plugin {
  const engineDir = resolve(repoRoot, "vendor", "pdfcraft", "web", `pdfcraft-web-${version}`);
  const prefix = `/pdfcraft/${version}/`;
  return {
    name: "teams-pdfcraft-dev-routes",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? "/", "https://localhost");
        const page = PAGES.find((p) => url.pathname === `/${p}`);
        if (page) {
          req.url = `/${page}.html${url.search}`;
          return next();
        }
        if (!url.pathname.startsWith(prefix)) return next();
        let rel = decodeURIComponent(url.pathname.slice(prefix.length));
        if (rel === "" || rel.endsWith("/")) rel += "index.html";
        const file = resolve(engineDir, rel);
        if (!file.startsWith(engineDir + sep) || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader("Content-Type", MIME[extname(file)] ?? "application/octet-stream");
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig(({ command }) => {
  const version = readPdfCraftVersion();
  return {
    base: "/",
    root: webDir,
    publicDir: false,
    plugins: [react(), ...(command === "serve" ? [basicSsl(), devRoutes(version)] : [])],
    define: {
      __ENTRA_APP_ID__: JSON.stringify(readEntraAppId()),
      __PDFCRAFT_VERSION__: JSON.stringify(version),
    },
    server: { port: 53000, strictPort: true },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      assetsDir: "assets",
      sourcemap: false,
      rollupOptions: {
        input: Object.fromEntries(PAGES.map((p) => [p, resolve(webDir, `${p}.html`)])),
      },
    },
    test: {
      environment: "jsdom",
      include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    },
  };
});
