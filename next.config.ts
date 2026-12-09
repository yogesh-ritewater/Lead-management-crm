import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Daily lead files are uploaded through a server action; the default limit is 1 MB.
  experimental: {
    serverActions: { bodySizeLimit: "20mb" },
    // Client cache: a page opened in the last 60 s shows again at once (no loader) when you go back to it.
    // Saving anything (a call, an assignment, an import) clears it, so changes still show straight away.
    staleTimes: { dynamic: 60 },
  },
  partialPrefetching: true,
  // Development only: lets phones and other PCs on the office network use the dev server
  // (http://192.168.x.x:3100). Without this, Next.js blocks live reload and some requests from them.
  allowedDevOrigins: ["192.168.*.*"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
