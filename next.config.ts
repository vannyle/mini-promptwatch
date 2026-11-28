import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Keep the dev indicator clear of the sidebar's settings link.
  devIndicators: { position: "bottom-right" },
  // "Fixes" was renamed to "Needs update" (the assignment's term); keep old links working.
  async redirects() {
    return [{ source: "/projects/:id/fixes", destination: "/projects/:id/needs-update", permanent: false }];
  },
  partialPrefetching: true,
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
