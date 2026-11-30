# For plain `nix-shell`; the flake is the source of truth.
# `nix develop` (or direnv + .envrc) pins nixpkgs through flake.lock, this uses <nixpkgs>.
let
  pkgs = import <nixpkgs> { };
in
pkgs.callPackage ./nix/dev-shell.nix { }
