// Kolom yang membentuk satu baris data majemuk, dan bentuk key-nya.
//
// Berdiri sendiri TANPA satu pun impor. Itu disengaja: berkas ini dipakai tiga
// pihak yang tidak saling mengenal —
//
//   halaman supplier   (perbaikan & pengajuan perubahan)
//   panel verifikasi   (memilih kolom mana yang ditolak)
//   scripts/check-rules (pemeriksa aturan, berjalan di Node polos)
//
// Yang terakhir itu alasan tidak adanya impor. Node tidak mengenal alias "@/",
// jadi modul apa pun yang memakainya tidak bisa diimpor pemeriksa — dan
// pemeriksa yang tidak bisa mengimpor kode aslinya akhirnya menyalin isinya.
// Salinan itu pernah ada, dan sempat basi berbulan-bulan: ia masih memuat
// kolom `email` pada kontak setelah kolomnya dibuang, sehingga tesnya menuntut
// 6 kolom pada kode yang memberi 5 — dan tetap hijau, karena yang diuji adalah
// salinannya sendiri.

/**
 * Kolom kontak yang bisa diubah supplier.
 *
 * `name` tidak ada di sini: ia turunan dari nama depan & belakang, dan server
 * menolak perubahan langsung atasnya. `email` juga tidak: satu supplier punya
 * satu email, dan tempatnya di level vendor — bukan di tiap kontak.
 */
export const CONTACT_COLUMNS: { col: string; label: string }[] = [
  { col: "first_name", label: "Nama Depan Kontak" },
  { col: "last_name", label: "Nama Belakang Kontak" },
  { col: "contact_type", label: "Tipe Kontak" },
  { col: "phone", label: "No. HP 1" },
  { col: "phone2", label: "No. HP 2" },
];

/**
 * Kolom rekening yang bisa diubah supplier.
 *
 * `bank_name` tidak ada di sini: ia turunan dari singkatan bank & nomor
 * rekening, dirakit server setiap kali salah satunya berubah.
 */
export const BANK_COLUMNS: { col: string; label: string }[] = [
  { col: "bank_country", label: "Negara Bank" },
  { col: "bank_group", label: "Bank Grup" },
  { col: "bank_currency", label: "Mata Uang" },
  { col: "bank_account_name", label: "Nama Pemilik Rekening" },
  { col: "bank_account_number", label: "Nomor Rekening" },
];

/** Kolom yang membentuk satu baris data majemuk; kosong untuk nilai tunggal. */
export function columnsOf(reviewKey: string): { col: string; label: string }[] {
  if (reviewKey.startsWith("contact.")) return CONTACT_COLUMNS;
  if (reviewKey.startsWith("bank.")) return BANK_COLUMNS;
  return [];
}

/**
 * Key sebuah kolom tunggal: bank.4.bank_account_number, bukan bank.4.
 *
 * Verifikator boleh menyebut kolom mana yang salah saat menolak, dan yang
 * dibuka untuk supplier hanya kolom itu. Karena itu daftar field yang terbuka
 * bisa berisi key baris MAUPUN key kolom, dan setiap pembacanya harus tahu
 * bedanya.
 */
export function isColumnKey(key: string): boolean {
  const p = key.split(".");
  return p.length === 3 && (p[0] === "contact" || p[0] === "bank" || p[0] === "mapping");
}

/** Seluruh kolom yang bisa diubah dari satu key yang terbuka. */
export function fixKeysOf(reviewKey: string): string[] {
  if (reviewKey.startsWith("vendor.")) {
    // vendor_tax_category dihitung sistem dari objek pajak, tidak diketik manual.
    return reviewKey === "vendor.vendor_tax_category" ? [] : [reviewKey];
  }
  // Sudah menunjuk satu kolom — tidak ada yang perlu dijabarkan lagi.
  if (isColumnKey(reviewKey)) return [reviewKey];
  const cols = columnsOf(reviewKey);
  if (cols.length > 0) return cols.map((c) => `${reviewKey}.${c.col}`);
  if (reviewKey.startsWith("mapping.")) return [`${reviewKey}.kode_boq`];
  return []; // document.* diganti lewat unggah berkas
}

/** Key baris dari sebuah key kolom: bank.4.bank_account_number → bank.4. */
export function rowKeyOf(key: string): string {
  const p = key.split(".");
  return p.length === 3 ? `${p[0]}.${p[1]}` : key;
}
