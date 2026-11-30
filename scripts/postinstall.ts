/**
 * Installs the Elm tools elm-tooling.json pins into node_modules/.bin, unless the Nix dev shell
 * provides them (ELM_FROM_NIX). There it removes links an install outside the shell left behind,
 * which would otherwise shadow the shell's tools.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { BIN, ELM_TOOLS, ROOT } from "./tools.ts";

if (process.env.ELM_FROM_NIX) {
  for (const name of ELM_TOOLS) fs.rmSync(path.join(BIN, name), { force: true });
} else {
  const elmTooling = createRequire(import.meta.url).resolve("elm-tooling");
  execFileSync(process.execPath, [elmTooling, "install"], { cwd: ROOT, stdio: "inherit" });
}
