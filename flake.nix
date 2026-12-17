{
  description = "Marble poll: dev shell with what the server needs to run";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs = { nixpkgs, ... }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin" ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in
    {
      devShells = forAllSystems (system:
        let pkgs = nixpkgs.legacyPackages.${system}; in
        {
          # `nix develop`, then `npm run dev`
          default = pkgs.mkShell { packages = [ pkgs.nodejs_26 ]; };
        });
    };
}
