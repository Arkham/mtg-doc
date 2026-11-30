# Shared by flake.nix and shell.nix so `nix develop` and `nix-shell` give the same tools.
{ pkgs, lib }:

let
  # Node 24 mirrors CI (.github/workflows/ci.yml); pnpm 10 mirrors packageManager.
  nodejs = pkgs.nodejs_24;
  pnpm = pkgs.pnpm_10;
  # The Elm toolchain comes from here, and `pnpm install` skips elm-tooling's copies (ELM_FROM_NIX,
  # see scripts/postinstall.ts); elm-tooling.json still pins the versions for everyone else.
  elmTools = {
    inherit (pkgs.elmPackages)
      elm
      elm-format
      elm-json
      elm-test-rs
      ;
  };
  pinned = (builtins.fromJSON (builtins.readFile ../elm-tooling.json)).tools;
  drifted = lib.filterAttrs (name: tool: tool.version != pinned.${name} or null) elmTools;
  driftWarnings = lib.concatStrings (
    lib.mapAttrsToList (name: tool: ''
      echo "warning: nixpkgs has ${name} ${tool.version}, elm-tooling.json pins ${pinned.${name} or "nothing"}"
    '') drifted
  );
in
pkgs.mkShell {
  packages = [
    nodejs
    pnpm
    pkgs.git
  ]
  ++ lib.attrValues elmTools;

  ELM_FROM_NIX = "1";

  # Playwright fetches browsers into ~/.cache/ms-playwright, which works as-is on macOS.
  # On NixOS/Linux the browsers need system libraries; either install them for your distro
  # or reuse nixpkgs' copy (requires @playwright/test to match pkgs.playwright-driver.version):
  # PLAYWRIGHT_BROWSERS_PATH = "${pkgs.playwright-driver.browsers}";
  # PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";

  shellHook = ''
    echo "mtg-doc: node $(node --version), pnpm $(pnpm --version), elm $(elm --version)"
    ${driftWarnings}
    if [ ! -f .env ] && [ -f .env.example ]; then
      echo "tip: cp .env.example .env  # then fill in LLM_* (optional: the app also runs list-only)"
    fi
  '';
}
