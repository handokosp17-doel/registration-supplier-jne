import type { NextConfig } from "next";

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:8080";

const nextConfig: NextConfig = {
  // "standalone" hanya untuk image Docker (frontend/Dockerfile mengisi
  // NEXT_OUTPUT). Vercel dan `npm run dev` / `npm start` di laptop tidak
  // terpengaruh.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // Folder proyek ditetapkan, tidak ditebak. Next menebaknya dari lockfile
  // terdekat ke atas, dan package-lock.json di folder home (sisa npm install
  // yang salah tempat) membuatnya memilih folder home: `npm run dev` lalu
  // menjawab 404 untuk semua halaman selain beranda.
  turbopack: { root: __dirname },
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
