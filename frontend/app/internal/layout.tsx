// Layout area internal staf JNE.
//
// Tugas utamanya satu: memastikan halaman-halaman ini tidak pernah masuk indeks
// mesin pencari. Alamatnya sudah disamarkan lewat middleware, tapi kalau ada
// yang membagikan tautannya, crawler tidak boleh ikut mengabadikannya.
//
// Catatan: area ini sengaja TIDAK dicantumkan di robots.txt. Menulis
// "Disallow: /<alamat-rahasia>" di berkas yang bisa dibaca siapa saja justru
// membocorkan alamat yang ingin disamarkan.

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Dashboard Staf",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
};

export default function InternalLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
