// Pemetaan antara key field review dan key perbaikan.
//
//	review key  : vendor.address · contact.7 · mapping.3 · document.9
//	fix key     : vendor.address · contact.7.phone · mapping.3.kode_boq
//
// Satu contact person diwakili satu key review, tetapi punya beberapa kolom
// yang bisa diubah — itulah kenapa keduanya tidak selalu satu lawan satu.

import { Contact, FieldBlock, Vendor } from "@/lib/types";

// `name` tidak ada di sini: ia turunan dari nama depan & belakang, dan server
// menolak perubahan langsung atasnya.
export const CONTACT_COLUMNS: { col: keyof Contact; label: string }[] = [
  { col: "first_name", label: "Nama Depan Kontak" },
  { col: "last_name", label: "Nama Belakang Kontak" },
  { col: "contact_type", label: "Tipe Kontak" },
  { col: "phone", label: "No. HP 1" },
  { col: "phone2", label: "No. HP 2" },
  { col: "email", label: "Email" },
];

/** contact.7.phone → contact.7 */
export function reviewKeyOfFix(fixKey: string): string {
  const p = fixKey.split(".");
  if (p.length === 2 && p[0] === "vendor") return fixKey;
  if (p.length === 3 && (p[0] === "contact" || p[0] === "mapping")) return `${p[0]}.${p[1]}`;
  return "";
}

/** Seluruh kolom yang bisa diubah dari satu key review. */
export function fixKeysOf(reviewKey: string): string[] {
  if (reviewKey.startsWith("vendor.")) {
    // vendor_tax_category dihitung sistem dari objek pajak, tidak diketik manual.
    return reviewKey === "vendor.vendor_tax_category" ? [] : [reviewKey];
  }
  if (reviewKey.startsWith("contact.")) {
    return CONTACT_COLUMNS.map((c) => `${reviewKey}.${String(c.col)}`);
  }
  if (reviewKey.startsWith("mapping.")) return [`${reviewKey}.kode_boq`];
  return []; // document.* diganti lewat unggah berkas
}

/**
 * Nilai yang sekarang tersimpan untuk sebuah fix key.
 *
 * Dipakai sebagai isian awal supaya supplier memperbaiki data yang ada, bukan
 * mengisi kolom kosong dan menebak formatnya.
 */
export function currentValue(v: Vendor, fixKey: string): string {
  const p = fixKey.split(".");
  if (p.length === 2 && p[0] === "vendor") {
    return String((v as unknown as Record<string, unknown>)[p[1]] ?? "");
  }
  if (p.length === 3 && p[0] === "contact") {
    const ct = v.contacts?.find((c) => String(c.id) === p[1]);
    return ct ? String((ct as unknown as Record<string, unknown>)[p[2]] ?? "") : "";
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

  Object.entries(proposals).forEach(([key, value]) => {
    const next = value.trim();
    if (!next || next === currentValue(v, key)) return;
    out.push({ key, new_value: next, reason: reasonFor(key) });
  });

  // Dokumen tidak punya nilai teks; berkasnya menyusul di bagian multipart.
  Object.keys(files).forEach((key) =>
    out.push({ key, new_value: "", reason: reasonFor(key) })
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
  return blocks.find((b) => b.fields.includes(review))?.id ?? review;
}

/** Nama paket untuk ditampilkan di label alasan. */
export function groupTitle(key: string, blocks: FieldBlock[], fallback: string): string {
  const review = reviewKeyOfFix(key) || key;
  return blocks.find((b) => b.fields.includes(review))?.label ?? fallback;
}
