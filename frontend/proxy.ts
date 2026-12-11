// Penyamaran alamat area internal staf JNE.
//
// Halaman staf sesungguhnya ada di folder app/internal/. Yang boleh diakses
// hanyalah alamat rahasia dari STAFF_PATH; proxy ini yang menerjemahkannya:
//
//   /<STAFF_PATH>/login   →  (rewrite)  →  /internal/login
//   /internal/login       →  404                    ← pintu belakang ditutup
//
// Tanpa penutupan itu, /internal akan jadi alamat kedua yang justru gampang
// ditebak, dan penyamarannya tidak ada artinya.
//
// Sekali lagi: ini bukan pengaman. Backend tetap memeriksa token pada setiap
// permintaan; proxy ini hanya mengatur alamat.
//
// proxy.ts (dulu middleware.ts) berjalan di Node.js, jadi STAFF_PATH dibaca
// dari environment SETIAP permintaan — mengganti alamat konsol cukup mengubah
// environment lalu menyalakan ulang, tanpa build ulang. Lihat lib/staffPath.ts.

import { NextRequest, NextResponse } from "next/server";
import { staffPathFromEnv } from "@/lib/staffPath";

/** Folder asli halaman staf di dalam app/. */
const CANONICAL = "/internal";

/** Alamat tanpa route — dipakai untuk memunculkan halaman 404 milik Next. */
const NOT_FOUND = "/_not-found-internal";

function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Akses langsung ke folder asli tidak diizinkan.
  if (isUnder(pathname, CANONICAL)) {
    const url = req.nextUrl.clone();
    url.pathname = NOT_FOUND;
    return NextResponse.rewrite(url);
  }

  const gate = `/${staffPathFromEnv()}`;
  if (isUnder(pathname, gate)) {
    const url = req.nextUrl.clone();
    url.pathname = CANONICAL + pathname.slice(gate.length);
    return NextResponse.rewrite(url);
  }

  return NextResponse.next();
}

export const config = {
  // Lewati API, aset Next, dan berkas statis — proxy ini hanya soal halaman.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|jne-logo.svg).*)"],
};
