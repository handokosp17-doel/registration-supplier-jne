import type { NextConfig } from "next";

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:8080";

const nextConfig: NextConfig = {
  // "standalone" hanya untuk image Docker (frontend/Dockerfile mengisi
  // NEXT_OUTPUT). Vercel dan `npm run dev` / `npm start` di laptop tidak
  // terpengaruh.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${BACKEND_URL}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
