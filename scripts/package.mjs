#!/usr/bin/env node
// npm run package: build, then zip exactly the runtime files into inspectr.zip.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { REPO, RUNTIME_FILES, build } from "./build.mjs";

await build();
const zip = path.join(REPO, "inspectr.zip");
fs.rmSync(zip, { force: true });
const files = [...RUNTIME_FILES, "dist/content.js", "dist/catalog.js"].filter((f) => fs.existsSync(path.join(REPO, f)));
execFileSync("zip", ["-r", "-X", "-q", zip, ...files, "-x", "*.DS_Store", "*/.*"], { cwd: REPO, stdio: "inherit" });
execFileSync("unzip", ["-l", zip], { stdio: "inherit" });
