// Jenis dokumen yang dikenal sistem.
//
// Dulu daftar ini hidup di dalam formulir registrasi supplier — satu-satunya
// tempat yang membutuhkannya. Layar superadmin sekarang juga membutuhkannya:
// kolom "Dokumen wajib" pada objek pajak dan Sertifikat Khusus menyebut nama
// dokumen, dan nama yang diketik bebas di sana tidak akan pernah cocok dengan
// dokumen yang benar-benar diminta formulir. Satu salah ketik berarti supplier
// diberi tahu ia perlu melampirkan sesuatu yang tidak ada kotak unggahnya.
//
// Berkas ini sengaja tanpa dependensi apa pun — tanpa React, tanpa alias "@/" —
// supaya scripts/check-rules.mjs bisa mengimpornya langsung dan mengujinya
// terhadap kode yang sungguhan, bukan terhadap salinan yang lama-lama basi.

export const DOC_TYPES = [
  "NPWP",
  "KTP",
  "NIB",
  "Akta Pendirian",
  "Surat Keterangan Non PKP",
  "Surat Pengukuhan PKP (SPPKP)",
  "Sertifikat Badan Usaha / Kompetensi Kerja (SBU)",
  "SKET Legalisir KPP",
  "Bukti Setor PPh 0,5%",
  "SKB PPh 23 (Legalisir KPP)",
  "Surat Pernyataan Software License",
  // Dokumen vendor luar negeri. Keduanya OPSIONAL: tanpa DGT dan SKD/COR yang
  // sah, PPh Pasal 26 dipotong penuh 20% — dan itu keputusan yang boleh diambil
  // supplier. Mewajibkannya justru menutup pintu bagi yang rela dipotong penuh.
  "Form DGT",
  "Surat Keterangan Domisili (SKD) / Certificate of Residence (COR)",
];

/**
 * Dokumen yang menempel pada satu objek pajak, bukan pada suppliernya.
 *
 * Tidak ikut DOC_TYPES karena formulir memperlakukannya berbeda: kartunya
 * muncul sekali per objek pajak, bukan sekali per registrasi. Tetapi ia tetap
 * boleh disebut sebagai "dokumen wajib" di layar superadmin.
 */
export const BOQ_DOC_TYPES = ["Surat PKS", "Surat Penawaran Harga"];

/** Semua nama dokumen yang sah ditulis pada kolom "Dokumen wajib". */
export const ALL_DOC_TYPES = [...DOC_TYPES, ...BOQ_DOC_TYPES];

/**
 * Kolom required_doc disimpan sebagai satu teks berisi nama dokumen yang
 * dipisah koma. Bentuk itu dipertahankan — seluruh pembacanya, termasuk export
 * ke ERP, sudah membacanya begitu — jadi yang berubah hanya cara mengisinya.
 */
export function parseDocs(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function joinDocs(docs: string[]): string {
  return docs.join(", ");
}

/** Surat Keterangan Bebas pemotongan PPh 23. */
export const DOC_SKB = "SKB PPh 23 (Legalisir KPP)";

/**
 * Dokumen yang wajib menyebut tanggal mulai DAN tanggal berakhir berlakunya —
 * cerminan ValidFromRequired di server (vendor/requireddocs.go).
 *
 * SKB membebaskan pemotongan hanya untuk pembayaran di dalam masa berlakunya,
 * jadi tanpa tanggal mulai Tim Tax tidak bisa menilainya.
 */
export function validFromRequired(docType: string): boolean {
  return docType.trim().toLowerCase() === DOC_SKB.toLowerCase();
}

/**
 * Dokumen yang Tanggal Terbit-nya (valid_from) wajib setiap kali berkasnya
 * diunggah: NIB, Surat PKS, dan Surat Penawaran Harga. Hanya tanggal terbit —
 * tanggal berakhirnya tetap tidak dituntut. Cerminan IssuedDateRequired di
 * server (vendor/requireddocs.go).
 */
export const ISSUED_DATE_REQUIRED = ["NIB", "Surat PKS", "Surat Penawaran Harga"];

export function issuedDateRequired(docType: string): boolean {
  return ISSUED_DATE_REQUIRED.includes(docType.trim());
}

/**
 * Keputusan UAT 2026-11-18: untuk sementara SETIAP dokumen wajib menyebut
 * nomornya. Masih akan diputuskan apakah cukup NPWP saja — bila ya, ubah ke
 * false. Cerminan docNumberWajibSemua di server (vendor/rules.go); keduanya
 * harus diubah bersama.
 */
export const DOC_NUMBER_WAJIB_SEMUA = true;

/** Apakah dokumen berjenis ini wajib bernomor? */
export function docNumberRequired(docType: string): boolean {
  if (DOC_NUMBER_WAJIB_SEMUA) return true;
  return docType.trim().toLowerCase() === "npwp";
}
