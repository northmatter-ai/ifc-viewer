// Copies the web-ifc WASM binary from node_modules into public/wasm so it is
// served from our own origin (never a CDN) and always matches the installed
// web-ifc version. Runs automatically on `npm install`, `npm run dev` and
// `npm run build`.
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = resolve(root, "node_modules/web-ifc/web-ifc.wasm");
const destDir = resolve(root, "public/wasm");

if (!existsSync(src)) {
  console.error(`[copy-wasm] ${src} not found. Run "npm install" first.`);
  process.exit(1);
}
mkdirSync(destDir, { recursive: true });
copyFileSync(src, resolve(destDir, "web-ifc.wasm"));
console.log("[copy-wasm] web-ifc.wasm -> public/wasm/");
