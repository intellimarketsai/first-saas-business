import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "first-saas-business.vercel.app" }],
        destination: "https://kinbu.tradiantq.com/:path*",
        permanent: true
      },
      { source: "/home", destination: "/", permanent: true },
      { source: "/ai-bos", destination: "/", permanent: true }
    ];
  }
};

export default nextConfig;
