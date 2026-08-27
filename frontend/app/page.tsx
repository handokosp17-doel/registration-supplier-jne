// / — halaman depan, khusus untuk supplier.
//
// Alamat ini yang dibagikan ke calon supplier, jadi isinya hanya soal mereka.
// Area internal staf JNE sengaja TIDAK ditautkan dari sini maupun dari halaman
// publik mana pun: tidak ada alasan memberi tahu supplier bahwa ada pintu
// internal, dan alamatnya pun disamarkan (lihat lib/staffPath.ts).
//
// Staf mengakses dashboardnya lewat alamat yang dibagikan secara internal.
//
// Tampilannya ada di HomeContent — komponen client, karena pilihan bahasa
// tinggal di peramban. Berkas ini tetap komponen server supaya metadata
// halaman (judul & deskripsi untuk mesin pencari) bisa diekspor dari sini.

import type { Metadata } from "next";
import HomeContent from "./HomeContent";

export const metadata: Metadata = {
  title: "Registrasi Supplier JNE",
  description: "Portal pendaftaran dan verifikasi supplier JNE Express.",
};

export default function HomePage() {
  return <HomeContent />;
}
