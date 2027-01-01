import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  poweredByHeader: false,
  transpilePackages: ["@evalgate/engine", "@evalgate/cli"],
  outputFileTracingRoot: root,
  webpack(config: { resolve?: { extensionAlias?: Record<string, string[]> } }) {
    // Workspace packages use the .js extensions required by Node.js ESM.
    config.resolve = {
      ...config.resolve,
      extensionAlias: {
        ...config.resolve?.extensionAlias,
        ".js": [".ts", ".tsx", ".js"]
      }
    };
    return config;
  }
};

export default nextConfig;
