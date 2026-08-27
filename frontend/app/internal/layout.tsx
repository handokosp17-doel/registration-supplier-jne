// Layout area internal staf JNE.
//
// Tugas utamanya satu: memastikan halaman-halaman ini tidak pernah masuk indeks
// mesin pencari. Alamatnya sudah disamarkan lewat middleware, tapi kalau ada
// yang membagikan tautannya, crawler tidak boleh ikut mengabadikannya.
//
// Catatan: area ini sengaja TIDAK dicantumkan di robots.txt. Menulis
// "Disallow: /<alamat-rahasia>" di berkas yang bisa dibaca siapa saja justru
// membocorkan alamat yang ingin disamarkan.

// Tugas keduanya: mengunci area ini ke Bahasa Indonesia.
//
// Tombol ID/EN hanya ada di sisi supplier. Penggunanya di sini karyawan JNE,
// dan istilah yang mereka pakai sehari-hari — Objek Pajak, PKP, Kode BOQ —
// memang istilah Indonesia; menerjemahkannya membuat layar lebih sulit dibaca,
// bukan lebih mudah. Menguncinya di sini, bukan sekadar menghilangkan
// tombolnya, membuat pilihan bahasa yang tersimpan dari sesi supplier tidak
// ikut terbawa saat komputer yang sama dipakai staf.
//
// lang="id" pada pembungkusnya menegaskan hal yang sama kepada pembaca layar,
// tanpa bergantung pada urutan efek terhadap <html lang> di akar.

import type { Metadata } from "next";
import { FixedLanguageProvider } from "@/lib/i18n";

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
  return (
    <div lang="id">
      <FixedLanguageProvider lang="id">{children}</FixedLanguageProvider>
    </div>
  );
}
