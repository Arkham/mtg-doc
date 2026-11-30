/**
 * Local development: elm-watch hot-reloads the Elm app into public/elm/ while the API server (with
 * Vite for the rest) restarts on server changes. Ctrl+C stops both.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { BIN, toolEnv } from "./tools.ts";

const run = (command: string, args: string[]) =>
  spawn(path.join(BIN, command), args, { stdio: "inherit", env: toolEnv });

const elm = run("elm-watch", ["hot"]);
const server = run("tsx", [
  "watch",
  "--clear-screen=false",
  "--ignore",
  "decks/**",
  // The frontend is elm-watch's and Vite's to reload; only the server's own files restart it.
  "--ignore",
  "src/**/*.elm",
  "src/server/index.ts",
]);
const stop = () => {
  elm.kill();
  server.kill();
};
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, stop);
elm.on("exit", stop);
server.on("exit", stop);
