// Pemetaan antara key field review dan key perbaikan.
//
//	review key  : vendor.address · contact.7 · mapping.3 · bank.2 · document.9
//	fix key     : vendor.address · contact.7.phone · mapping.3.kode_boq ·
//	              bank.2.bank_account_number
//
// Satu contact person diwakili satu key review, tetapi punya beberapa kolom
// yang bisa diubah — itulah kenapa keduanya tidak selalu satu lawan satu.

import { bankAbbr } from "@/lib/banks";
import { blockOwns, FieldBlock, Vendor } from "@/lib/types";

// Kolom & bentuk key pindah ke lib/fieldColumns.ts supaya bisa diimpor
// pemeriksa aturan yang berjalan di Node polos — lihat catatan di sana.
// Di-ekspor ulang agar pemanggil lama tidak perlu diubah.
export {
  BANK_COLUMNS,
  CONTACT_COLUMNS,
  columnsOf,
  fixKeysOf,
  isColumnKey,
  rowKeyOf,
} from "@/lib/fieldColumns";

export const NEW_ROW_MARKER = "baru";

export type NewRowKind = "contact" | "bank" | "address";

/** Kolom wajib sebuah data baru — cerminan newRowKinds di server. */
export const NEW_ROW_REQUIRED: Record<NewRowKind, string[]> = {
  contact: ["first_name", "contact_type", "phone", "email"],
  address: ["address_type", "country", "province", "city", "postal_code", "address"],
  bank: ["bank_group", "bank_account_name", "bank_account_number", "bank_currency", "bank_country", "bank_swift_code"],
};

export const NEW_ROW_LABEL: Record<NewRowKind, string> = {
  contact: "Kontak Baru",
  bank: "Rekening Baru",
  address: "Alamat Baru",
};

/** Kelompok tempat data baru itu muncul, cocok dengan judul dari server. */
export const NEW_ROW_GROUP: Record<NewRowKind, string> = {
  contact: "Contact Person",
  bank: "Pembayaran & Bank",
  address: "Data Supplier",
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
  return kind === "contact" || kind === "bank" || kind === "address" ? kind : undefined;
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
  if (p.length === 3 && (p[0] === "contact" || p[0] === "mapping" || p[0] === "bank" || p[0] === "address"))
    return `${p[0]}.${p[1]}`;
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
    out[`${prefix}.bank_code3`] = bankAbbr(value);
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
  if (p.length === 3 && p[0] === "address") {
    const a = v.addresses?.find((x) => String(x.id) === p[1]);
    return a ? String((a as unknown as Record<string, unknown>)[p[2]] ?? "") : "";
  }
  if (p.length === 3 && p[0] === "bank") {
    const acc = v.bank_accounts?.find((b) => String(b.id) === p[1]);
    return acc ? String((acc as unknown as Record<string, unknown>)[p[2]] ?? "") : "";
  }
  if (p.length === 3 && p[0] === "mapping") {
    // Dibaca sama seperti kontak & rekening, bukan hanya kode_boq.
    //
    // Dua dari tiga kolomnya menyimpan id (objek pajak & Sertifikat Khusus),
    // dan id kosong datang sebagai null — dijadikan "" supaya "belum memakai
    // sertifikat" tidak pernah terbaca sebagai kata "null" di kotak isian.
    const m = v.mappings?.find((x) => String(x.id) === p[1]);
    if (!m) return "";
    const raw = (m as unknown as Record<string, unknown>)[p[2]];
    if (raw === null || raw === undefined) return "";
    // Tarif khusus disimpan sebagai pecahan (0.015) tetapi diketik & dibaca
    // dalam persen ("1,5") — sama dengan cara server membacanya kembali.
    if (p[2] === "rate_override" && typeof raw === "number") {
      return String(Math.round(raw * 100 * 10000) / 10000).replace(".", ",");
    }
    return String(raw);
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
  reasons: Record<string, string> = {},
  owners: Record<string, string> = {}
): { key: string; new_value: string; reason: string; owner?: string }[] {
  const out: { key: string; new_value: string; reason: string; owner?: string }[] = [];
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
  //
  // Dokumen baru milik satu rekening membawa pemiliknya (bank.4 / bank.baru1).
  Object.keys(files).forEach((key) =>
    out.push({
      key,
      new_value: isNewDocKey(key) ? (proposals[key] ?? "").trim() : "",
      reason: reasonFor(key),
      ...(owners[key] ? { owner: owners[key] } : {}),
    })
  );

  return out;
}

/**
 * Cluster sebuah data: id blok bila ia anggota blok, atau key datanya sendiri.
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
  // keduanya menghasilkan cluster yang berbeda — kotak alasan tersimpan di bawah
  // "contact.7" sementara yang dicari "contact.7.first_name", dan tombol kirim
  // menolak selamanya dengan "alasan belum diisi" padahal alasannya terisi.
  return blocks.find((b) => blockOwns(b, review))?.id ?? review;
}

/** Nama cluster untuk ditampilkan di label alasan. */
export function groupTitle(key: string, blocks: FieldBlock[], fallback: string): string {
  const review = reviewKeyOfFix(key) || key;
  return blocks.find((b) => blockOwns(b, review))?.label ?? fallback;
}
