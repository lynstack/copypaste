import {
  appFileFallbacks,
  localeRewrites,
  mountRewrites,
} from "@lynstack/copypaste/next/locale-rewrites";
import type { NextConfig } from "next";
import config from "./copypaste.config";
import { projectRoot } from "./project-root";

// The path the app is mounted under: its pages, API and files, by rewrites to the routes
// here. Read at build, as every setting written in below.
const mountedAt = config.basePath();

const nextConfig: NextConfig = {
  // The settings read at build, checked, written into the server's code; the browser's gets the
  // base path alone, since below a path its script files load without the site password.
  compiler: config.writtenAtBuild(),
  // Next.js's own files below the base path too: a proxy in front forwards that one path, and the
  // site password covers them. The host's pages in this build load theirs from there as well.
  assetPrefix: mountedAt,
  // A self-contained server in .next/standalone, which the Dockerfile copies; Vercel ignores it.
  output: "standalone",
  outputFileTracingRoot: projectRoot,
  cacheComponents: true,
  reactCompiler: true,
  partialPrefetching: true,
  turbopack: {
    root: projectRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return {
      beforeFiles: [
        ...mountRewrites(mountedAt),
        ...localeRewrites(mountedAt, config.defaultLocale()),
      ],
      // The app's robots.txt, sitemap.xml and install icons, unless the site serves its own.
      afterFiles: appFileFallbacks(mountedAt),
      fallback: [],
    };
  },
};

export default nextConfig;
