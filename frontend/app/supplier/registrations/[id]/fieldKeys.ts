// Pemetaan antara key field review dan key perbaikan.
//
//	review key  : vendor.address · contact.7 · mapping.3 · bank.2 · document.9
//	fix key     : vendor.address · contact.7.phone · mapping.3.kode_boq ·
//	              bank.2.bank_account_number
//
// Satu contact person diwakili satu key review, tetapi punya beberapa kolom
// yang bisa diubah — itulah kenapa keduanya tidak selalu satu lawan satu.

import { BANKS } from "@/lib/banks";
import { blockOwns, Contact, FieldBlock, Vendor } from "@/lib/types";

// `name` tidak ada di sini: ia turunan dari nama depan & belakang, dan server
// menolak perubahan langsung atasnya. `email` juga tidak: satu supplier punya
// satu email, dan tempatnya di level vendor — bukan di tiap kontak.
export const CONTACT_COLUMNS: { col: keyof Contact; label: string }[] = [
  { col: "first_name", label: "Nama Depan Kontak" },
  { col: "last_name", label: "Nama Belakang Kontak" },
  { col: "contact_type", label: "Tipe Kontak" },
  { col: "phone", label: "No. HP 1" },
  { col: "phone2", label: "No. HP 2" },
];

// `bank_name` tidak ada di sini: ia turunan dari singkatan bank & nomor
// rekening, dan server menyusunnya ulang sendiri. `bank_code3` juga tidak —
// ia tidak diketik, melainkan ikut terkirim saat Bank Grup diganti.
export const BANK_COLUMNS: { col: string; label: string }[] = [
  { col: "bank_country", label: "Negara Bank" },
  { col: "bank_group", label: "Bank Grup" },
  { col: "bank_currency", label: "Mata Uang" },
  { col: "bank_account_name", label: "Nama Pemilik Rekening" },
  { col: "bank_account_number", label: "Nomor Rekening" },
];

// ===== Data baru (kontak / rekening) =====
//
// Key data yang belum ada memakai penanda "baru": contact.baru1.first_name.
// Bentuknya sengaja sama dengan key perbaikan biasa supaya pengelompokan
// alasan, daftar usulan, dan riwayat bekerja tanpa perlu tahu bedanya.
export const NEW_ROW_MARKER = "baru";

export type NewRowKind = "contact" | "bank";

/** Kolom wajib sebuah data baru — cerminan newRowKinds di server. */
export const NEW_ROW_REQUIRED: Record<NewRowKind, string[]> = {
  contact: ["first_name", "contact_type", "phone"],
  bank: ["bank_group", "bank_account_name", "bank_account_number", "bank_currency", "bank_country"],
};

export const NEW_ROW_LABEL: Record<NewRowKind, string> = {
  contact: "Kontak Baru",
  bank: "Rekening Baru",
};

/** Kelompok tempat data baru itu muncul, cocok dengan judul dari server. */
export const NEW_ROW_GROUP: Record<NewRowKind, string> = {
  contact: "Contact Person",
  bank: "Pembayaran & Bank",
};

export function isNewRowKey(key: string): boolean {
  const p = key.split(".");
  return (p.length === 2 || p.length === 3) && p[1]?.startsWith(NEW_ROW_MARKER);
}

/** true = slot dokumen opsional yang belum pernah diunggah. */
export function isNewDocKey(key: string): boolean {
  return key.startsWith("document.") && isNewRowKey(key);
}

export function newRowKindOf(key: string): NewRowKind | undefined {
  const kind = key.split(".")[0];
  return kind === "contact" || kind === "bank" ? kind : undefined;
}

/** true = seluruh kolom wajib data baru ini sudah terisi. */
export function newRowComplete(reviewKey: string, values: Record<string, string>): boolean {
  const kind = newRowKindOf(reviewKey);
  if (!kind) return false;
  return NEW_ROW_REQUIRED[kind].every((c) => (values[`${reviewKey}.${c}`] ?? "").trim() !== "");
}

/** contact.7.phone → contact.7 */
export function reviewKeyOfFix(fixKey: string): string {
  const p = fixKey.split(".");
  if (p.length === 2 && p[0] === "vendor") return fixKey;
  if (p.length === 3 && (p[0] === "contact" || p[0] === "mapping" || p[0] === "bank")) return `${p[0]}.${p[1]}`;
  return "";
}

/**
 * Kolom yang membentuk satu baris data majemuk.
 *
 * Kontak dan rekening sama-sama satu key review dengan beberapa kolom di
 * dalamnya. Sebelumnya hanya kontak yang punya perender khusus, sehingga
 * rekening jatuh ke editor tunggal dan hanya kolom pertamanya yang muncul —
 * empat sisanya tidak bisa diisi sama sekali. Daftarnya disatukan di sini
 * supaya penambahan jenis berikutnya tidak mengulang kekeliruan yang sama.
 */
export function columnsOf(reviewKey: string): { col: string; label: string }[] {
  if (reviewKey.startsWith("contact.")) {
    return CONTACT_COLUMNS.map((c) => ({ col: String(c.col), label: c.label }));
  }
  if (reviewKey.startsWith("bank.")) return BANK_COLUMNS;
  return [];
}

/** Seluruh kolom yang bisa diubah dari satu key review. */
export function fixKeysOf(reviewKey: string): string[] {
  if (reviewKey.startsWith("vendor.")) {
    // vendor_tax_category dihitung sistem dari objek pajak, tidak diketik manual.
    return reviewKey === "vendor.vendor_tax_category" ? [] : [reviewKey];
  }
  const cols = columnsOf(reviewKey);
  if (cols.length > 0) return cols.map((c) => `${reviewKey}.${c.col}`);
  if (reviewKey.startsWith("mapping.")) return [`${reviewKey}.kode_boq`];
  return []; // document.* diganti lewat unggah berkas
}

/**
 * Melengkapi perubahan Bank Grup dengan singkatan banknya.
 *
 * "Nama Bank" dirakit dari singkatan, bukan dari nama banknya, karena
 * singkatan itu tidak bisa diturunkan: "Bank BJB (Jabar Banten)" bersingkatan
 * BJB dan bukan JAB. Kalau hanya Bank Grup yang terkirim, Nama Bank akan tetap
 * mengeja bank yang lama.
 *
 * Dipasangkan di sini — satu tempat yang memutuskan apa yang dikirim — supaya
 * setiap kotak isian tidak perlu tahu soal ini.
 */
export function withPairedBankCode(fields: Record<string, string>): Record<string, string> {
  const out = { ...fields };
  Object.entries(fields).forEach(([key, value]) => {
    if (!key.startsWith("bank.") || !key.endsWith(".bank_group")) return;
    const prefix = key.slice(0, -".bank_group".length);
    // Bank di luar Indonesia diketik bebas dan tidak ada di BANKS; namanya
    // sendiri yang jadi sumber tiga hurufnya.
    out[`${prefix}.bank_code3`] = BANKS.find((b) => b.name === value)?.abbr ?? value;
  });
  return out;
}

/**
 * Nilai yang sekarang tersimpan untuk sebuah fix key.
 *
 * Dipakai sebagai isian awal supaya supplier memperbaiki data yang ada, bukan
 * mengisi kolom kosong dan menebak formatnya.
 */
export function currentValue(v: Vendor, fixKey: string): string {
  // Data baru belum punya isi sebelumnya — itu memang yang membedakannya.
  if (isNewRowKey(fixKey)) return "";
  const p = fixKey.split(".");
  if (p.length === 2 && p[0] === "vendor") {
    return String((v as unknown as Record<string, unknown>)[p[1]] ?? "");
  }
  if (p.length === 3 && p[0] === "contact") {
    const ct = v.contacts?.find((c) => String(c.id) === p[1]);
    return ct ? String((ct as unknown as Record<string, unknown>)[p[2]] ?? "") : "";
  }
  if (p.length === 3 && p[0] === "bank") {
    const acc = v.bank_accounts?.find((b) => String(b.id) === p[1]);
    return acc ? String((acc as unknown as Record<string, unknown>)[p[2]] ?? "") : "";
  }
  if (p.length === 3 && p[0] === "mapping") {
    return v.mappings?.find((x) => String(x.id) === p[1])?.kode_boq ?? "";
  }
  return "";
}

/** Urutan field alamat; keempatnya diedit lewat satu pemilih wilayah bertingkat. */
export const ADDRESS_KEYS = ["vendor.province", "vendor.city", "vendor.district", "vendor.village"];

/**
 * Menyaring usulan yang benar-benar berbeda dari isi sekarang.
 *
 * Supplier boleh membuka beberapa baris lalu hanya mengubah sebagian — anggota
 * blok sering dibuka sekadar untuk diperiksa. Yang dikirim cukup yang berubah;
 * server menolak usulan yang isinya sama dengan aslinya.
 */
export function changedProposals(
  v: Vendor,
  proposals: Record<string, string>,
  files: Record<string, File>,
  blocks: FieldBlock[] = [],
  reasons: Record<string, string> = {}
): { key: string; new_value: string; reason: string }[] {
  const out: { key: string; new_value: string; reason: string }[] = [];
  const reasonFor = (key: string) => reasons[groupKeyOf(key, blocks)] ?? "";

  Object.entries(withPairedBankCode(proposals)).forEach(([key, value]) => {
    const next = value.trim();
    if (!next || next === currentValue(v, key)) return;
    // Dokumen ditangani di bawah supaya tidak terkirim dua kali: nilai dan
    // berkasnya berada di dua tempat, tetapi usulannya tetap satu baris.
    if (key.startsWith("document.")) return;
    out.push({ key, new_value: next, reason: reasonFor(key) });
  });

  // Dokumen: berkasnya menyusul di bagian multipart.
  //
  // Untuk dokumen BARU, nilainya adalah jenis dokumennya — itulah yang
  // menentukan baris apa yang dibuat server nanti. Untuk penggantian berkas
  // dokumen lama, nilainya kosong karena jenisnya sudah melekat pada barisnya.
  Object.keys(files).forEach((key) =>
    out.push({
      key,
      new_value: isNewDocKey(key) ? (proposals[key] ?? "").trim() : "",
      reason: reasonFor(key),
    })
  );

  return out;
}

/**
 * Paket sebuah data: id blok bila ia anggota blok, atau key datanya sendiri.
 *
 * Dipakai untuk mengelompokkan alasan — satu peristiwa (pindah kantor) cukup
 * dijelaskan sekali, meski menyentuh enam kolom alamat.
 */
export function groupKeyOf(key: string, blocks: FieldBlock[]): string {
  const review = reviewKeyOfFix(key) || key;
  // Fallback-nya review key, BUKAN key yang masuk.
  //
  // Fungsi ini dipanggil dari dua ruang kunci sekaligus: baris data memakai key
  // review (contact.7), sedangkan usulan perubahan memakai key perbaikan
  // (contact.7.first_name). Selama fallback-nya mengembalikan key aslinya,
  // keduanya menghasilkan grup yang berbeda — kotak alasan tersimpan di bawah
  // "contact.7" sementara yang dicari "contact.7.first_name", dan tombol kirim
  // menolak selamanya dengan "alasan belum diisi" padahal alasannya terisi.
  return blocks.find((b) => blockOwns(b, review))?.id ?? review;
}

/** Nama paket untuk ditampilkan di label alasan. */
export function groupTitle(key: string, blocks: FieldBlock[], fallback: string): string {
  const review = reviewKeyOfFix(key) || key;
  return blocks.find((b) => blockOwns(b, review))?.label ?? fallback;
}
