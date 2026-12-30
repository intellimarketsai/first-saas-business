import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async redirects() {
    return [
      { source: "/home", destination: "/", permanent: true },
      { source: "/ai-bos", destination: "/", permanent: true }
    ];
  }
};

export default nextConfig;
