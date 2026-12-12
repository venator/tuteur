{
  description = "tuteur, the harness of a small website edited by its owner: development environment";

  # The channel whose Playwright browsers match the npm `@playwright/test` version (1.59.1), as the sites' dev shells.
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";

  outputs = {nixpkgs, ...}: let
    supportedSystems = ["x86_64-linux" "aarch64-linux"];
    forEachSupportedSystem = f:
      nixpkgs.lib.genAttrs supportedSystems (system: f nixpkgs.legacyPackages.${system});
  in {
    devShells = forEachSupportedSystem (pkgs: let
      # Chromium only, for the starter's tests (npm run try-starter). The npm `@playwright/test` version, here and in
      # the starter, must equal pkgs.playwright-driver.version, or Playwright looks for other builds.
      browsers = pkgs.playwright-driver.browsers-chromium;
    in {
      default = pkgs.mkShellNoCC {
        packages = with pkgs; [
          # Astro 7 needs Node >= 22.12; .node-version says which one CI uses.
          nodejs_24
          git
          gh
          jq
        ];

        env = {
          ASTRO_TELEMETRY_DISABLED = "1";
          PLAYWRIGHT_BROWSERS_PATH = "${browsers}";
          PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          PLAYWRIGHT_DRIVER_VERSION = pkgs.playwright-driver.version;
        };

        shellHook = ''
          echo "tuteur dev shell: node $(node --version), playwright ${pkgs.playwright-driver.version} (chromium)"
        '';
      };
    });

    formatter = forEachSupportedSystem (pkgs: pkgs.alejandra);
  };
}
