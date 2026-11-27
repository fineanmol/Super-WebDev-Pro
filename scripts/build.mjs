#!/usr/bin/env node
// Build script (npm run build / watch / package, and the E2E harness).
//
//   node scripts/build.mjs                 # bundle into ./dist
//   node scripts/build.mjs --outdir <dir>  # bundle into <dir> (E2E_BUILD_DIR)
//   node scripts/build.mjs --watch
//   node scripts/build.mjs --e2e --outdir <dir>  # test-only bundle (see below)
//
// The E2E flag (__INSPECTR_E2E__) opens the HUD's shadow root so Playwright
// can drive it. Shipped builds keep it closed, so page scripts cannot read or
// click the HUD. Never write an E2E bundle into the repo's dist/.
//
// Outputs
//   dist/content.js  the content script (src/content.js and everything it imports)
//   dist/catalog.js  tool catalog + layout helpers as window.InspectrCatalog for
//                    the popup and the permissions page (no content code)
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Every file or folder the packed extension needs (dist/ is built).
export const RUNTIME_FILES = [
  "manifest.json",
  "background.js",
  "background",
  "popup.html",
  "popup.js",
  "permissions.html",
  "permissions.js",
  "welcome.html",
  "welcome.js",
  "styles.css",
  "privacy-policy.html",
  "assets",
];

function entries(outdir, { e2e = false } = {}) {
  return [
    { entryPoints: [path.join(REPO, "src/content.js")], outfile: path.join(outdir, "content.js"), format: "iife" },
    { entryPoints: [path.join(REPO, "src/core/tool-catalog.js")], outfile: path.join(outdir, "catalog.js"), format: "iife", globalName: "InspectrCatalog" },
  ].map((e) => ({ bundle: true, logLevel: "warning", target: "chrome110", define: { __INSPECTR_E2E__: e2e ? "true" : "false" }, ...e }));
}

export async function build({ outdir = path.join(REPO, "dist"), e2e = false } = {}) {
  if (e2e && path.resolve(outdir) === path.join(REPO, "dist")) throw new Error("Refusing to write an E2E bundle into the repo's dist/.");
  fs.mkdirSync(outdir, { recursive: true });
  await Promise.all(entries(outdir, { e2e }).map((opts) => esbuild.build(opts)));
  return outdir;
}

// Build into <dir>/dist and copy every runtime file next to it, giving a
// self-contained unpacked extension that other builds cannot overwrite.
export async function buildExtensionDir(dir, { e2e = false } = {}) {
  const target = path.resolve(dir);
  if (target === REPO) throw new Error("buildExtensionDir needs a directory outside the repo root.");
  fs.mkdirSync(target, { recursive: true });
  for (const rel of RUNTIME_FILES) {
    const from = path.join(REPO, rel);
    if (!fs.existsSync(from)) continue;
    fs.rmSync(path.join(target, rel), { recursive: true, force: true });
    fs.cpSync(from, path.join(target, rel), { recursive: true });
  }
  await build({ outdir: path.join(target, "dist"), e2e });
  return target;
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf("--outdir");
  const outdir = i >= 0 ? path.resolve(args[i + 1]) : path.join(REPO, "dist");
  const e2e = args.includes("--e2e");
  if (e2e && outdir === path.join(REPO, "dist")) throw new Error("--e2e needs --outdir outside the repo's dist/.");
  if (args.includes("--watch")) {
    const ctxs = await Promise.all(entries(outdir, { e2e }).map((opts) => esbuild.context(opts)));
    await Promise.all(ctxs.map((c) => c.watch()));
    console.log(`watching -> ${outdir}`);
    return;
  }
  await build({ outdir, e2e });
  console.log(`built -> ${path.relative(process.cwd(), outdir) || "."}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
