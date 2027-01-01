import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  poweredByHeader: false,
  transpilePackages: ["@evalgate/engine", "@evalgate/cli"],
  turbopack: { root },
  outputFileTracingRoot: root
};

export default nextConfig;
