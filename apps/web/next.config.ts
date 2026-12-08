import type { NextConfig } from "next";

/**
 * Static export: the web app is a client-side SPA that talks to the shared API.
 * The same `out/` folder is served by any static host, by the API itself (WEB_DIST_DIR),
 * and is bundled into the Tauri desktop app.
 */
const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ["@scout/api-client", "@scout/core", "@scout/design-tokens", "@scout/sync-engine", "@scout/types"],
  devIndicators: false,
};
export default config;
