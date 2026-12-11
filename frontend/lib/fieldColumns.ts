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
 * menolak perubahan langsung atasnya.
 *
 * `email` = Email CP, email kerja kontak itu sendiri (Data Model 2026-12).
 * Email Perusahaan tetap satu per supplier, di level vendor (vendor.email).
 */
export const CONTACT_COLUMNS: { col: string; label: string }[] = [
  { col: "first_name", label: "Nama Depan" },
  { col: "last_name", label: "Nama Belakang" },
  { col: "contact_type", label: "Tipe Kontak" },
  { col: "department", label: "Departemen" },
  { col: "job_title", label: "Jabatan" },
  { col: "phone", label: "Nomor Kontak 1" },
  { col: "phone2", label: "Nomor Kontak 2" },
  { col: "email", label: "Email CP" },
];

/**
 * Kolom alamat tambahan (kartu #2 dst., key address.<id>). Alamat Utama tetap
 * field vendor.* biasa; lihat VendorAddress di backend/internal/model.
 *
 * Provinsi s.d. Kelurahan berurutan dan bersebelahan: untuk alamat di
 * Indonesia keempatnya digambar sebagai satu pemilih wilayah bertingkat.
 */
export const ADDRESS_COLUMNS: { col: string; label: string }[] = [
  { col: "address_type", label: "Jenis Alamat" },
  { col: "address_purpose", label: "Peruntukan Alamat" },
  { col: "country", label: "Negara" },
  { col: "province", label: "Provinsi" },
  { col: "city", label: "Kota/Kabupaten" },
  { col: "district", label: "Kecamatan" },
  { col: "village", label: "Kelurahan/Desa" },
  { col: "postal_code", label: "Kode Pos" },
  { col: "address", label: "Alamat Lengkap" },
];

/** Kolom wilayah alamat tambahan yang diedit lewat satu pemilih bertingkat. */
export const ADDRESS_REGION_COLUMNS = ["province", "city", "district", "village"];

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
  { col: "bank_account_number", label: "Nomor Rekening Bank" },
  { col: "bank_swift_code", label: "Swift Code" },
  { col: "bank_branch", label: "Cabang Bank" },
];

/**
 * Kolom objek pajak yang bisa diubah supplier.
 *
 * Hanya empat, karena tabel vendor_tax_mappings memang hanya menyimpan empat
 * hal. Jenis Transaksi Pajak, Objek Pajak Supplier, Kualifikasi, Tarif PPh,
 * Kategori PPh, dan Dokumen Wajib semuanya dibaca server lewat JOIN ke baris
 * referensi yang ditunjuk `pph_reference_id` — jadi memilih baris lain mengubah
 * keenamnya sekaligus, dan tidak ada jalan bagi keenamnya untuk saling
 * bertentangan.
 *
 * `note` adalah satu-satunya kalimat yang ditulis supplier sendiri di sini, dan
 * ia hanya berarti untuk objek pajak yang bernama "Lain-lain".
 *
 * Subjek Pajak Supplier tidak ada di sini: ia dikunci satu untuk seluruh
 * registrasi. Pilihan yang ditawarkan disaring ke subjek pajak yang sekarang,
 * dan server menolak yang di luar itu.
 */
export const MAPPING_COLUMNS: { col: string; label: string }[] = [
  { col: "pph_reference_id", label: "Objek Pajak Supplier" },
  { col: "special_provision_id", label: "Sertifikat Khusus" },
  { col: "note", label: "Keterangan Objek Pajak" },
  { col: "kode_boq", label: "Kode Bukti Potong Pajak / Kode Pajak BOQ" },
];

/**
 * Kolom objek pajak yang HANYA bisa diubah tim internal: tarif & kategori PPh
 * khusus vendor ini. Kosong = ikut tabel objek pajaknya.
 *
 * Tidak ada di MAPPING_COLUMNS karena supplier tidak boleh menentukan
 * potongan pajaknya sendiri — server juga menolaknya (vendor.IsStaffOnlyField).
 */
export const STAFF_MAPPING_COLUMNS: { col: string; label: string }[] = [
  { col: "rate_override", label: "Tarif PPh Khusus (%)" },
  { col: "pph_category_override", label: "Kategori PPh Khusus" },
];

/** Kolom yang boleh dikosongkan untuk kembali ke nilai tabel. */
export function isOverrideColumn(fixKey: string): boolean {
  return STAFF_MAPPING_COLUMNS.some((c) => fixKey.endsWith(`.${c.col}`));
}

/** columnsOf ditambah kolom khusus tim internal (koreksi dari panel verifikasi). */
export function staffColumnsOf(reviewKey: string): { col: string; label: string }[] {
  const cols = columnsOf(reviewKey);
  return reviewKey.startsWith("mapping.") ? [...cols, ...STAFF_MAPPING_COLUMNS] : cols;
}

/** Kolom yang membentuk satu baris data majemuk; kosong untuk nilai tunggal. */
export function columnsOf(reviewKey: string): { col: string; label: string }[] {
  if (reviewKey.startsWith("contact.")) return CONTACT_COLUMNS;
  if (reviewKey.startsWith("address.")) return ADDRESS_COLUMNS;
  if (reviewKey.startsWith("bank.")) return BANK_COLUMNS;
  if (reviewKey.startsWith("mapping.")) return MAPPING_COLUMNS;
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
  return p.length === 3 && (p[0] === "contact" || p[0] === "bank" || p[0] === "mapping" || p[0] === "address");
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
  return []; // document.* diganti lewat unggah berkas
}

/** Key baris dari sebuah key kolom: bank.4.bank_account_number → bank.4. */
export function rowKeyOf(key: string): string {
  const p = key.split(".");
  return p.length === 3 ? `${p[0]}.${p[1]}` : key;
}

/**
 * Peran satu kolom wilayah alamat tambahan di layar perbaikan:
 *
 *   "lead"     — Provinsi: tempat pemilih wilayah bertingkat digambar
 *   "follower" — Kota s.d. Kelurahan: ikut dipilih lewat pemilih itu
 *   null       — kolom biasa
 *
 * Hanya untuk alamat di Indonesia (negara kosong dianggap Indonesia). Alamat
 * luar negeri mengetik wilayahnya bebas, kolom per kolom.
 */
export function addressRegionRole(reviewKey: string, col: string, country: string): "lead" | "follower" | null {
  if (!reviewKey.startsWith("address.") || !ADDRESS_REGION_COLUMNS.includes(col)) return null;
  if ((country || "ID") !== "ID") return null;
  return col === "province" ? "lead" : "follower";
}
