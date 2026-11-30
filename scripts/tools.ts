/**
 * The Elm tools elm-tooling.json pins (elm, elm-format, ...): the copy `pnpm install` put in
 * node_modules/.bin, or, in the Nix dev shell (which skips that install), the shell's own.
 */
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");
export const BIN = path.join(ROOT, "node_modules/.bin");

export const ELM_TOOLS: string[] = Object.keys(
  JSON.parse(fs.readFileSync(path.join(ROOT, "elm-tooling.json"), "utf8")).tools,
);

export function tool(name: string): string {
  const local = path.join(BIN, name);
  return fs.existsSync(local) ? local : name;
}

/** For tools that find Elm on PATH themselves (elm-watch), as pnpm scripts do. */
export const toolEnv: NodeJS.ProcessEnv = {
  ...process.env,
  PATH: [BIN, process.env.PATH].filter(Boolean).join(path.delimiter),
};
