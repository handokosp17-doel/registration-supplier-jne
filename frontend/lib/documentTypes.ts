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
 * Dokumen urusan Tax dan Treasury — cerminan taxDocumentTypes dan
 * bankDocumentTypes di server (review/fields.go). Sisanya milik Procurement.
 */
export const TAX_DOC_TYPES = [
  "NPWP",
  "Surat Keterangan Non PKP",
  "SKET Legalisir KPP",
  "SKB PPh 23 (Legalisir KPP)",
  "Bukti Setor PPh 0,5%",
  "Surat Pernyataan Software License",
  "Form DGT",
  "Surat Keterangan Domisili (SKD) / Certificate of Residence (COR)",
];
export const BANK_DOC_TYPES = ["Surat Pernyataan Rekening dari Bank (Bermaterai)", "Buku Rekening / Rekening Koran"];

/**
 * Apakah dokumen ini milik Procurement menurut pembagian bawaan?
 * Cerminan DefaultScopeOfDocument (review/fields.go), termasuk kata kuncinya.
 * Pemindahan Field Ownership oleh superadmin tidak terlihat di sini — server
 * yang memutuskan akhirnya.
 */
export function isProcurementDoc(docType: string): boolean {
  const t = docType.trim();
  if (TAX_DOC_TYPES.includes(t) || BANK_DOC_TYPES.includes(t)) return false;
  const lower = t.toLowerCase();
  return !["rekening", "bank", "npwp", "pph", "pkp", "pajak", "skb", "suket", "kpp"].some((k) => lower.includes(k));
}

/**
 * Apakah dokumen berjenis ini wajib bernomor?
 *
 * Keputusan UAT 2026-11-26: untuk dokumen milik Procurement hanya nomor NPWP
 * yang wajib — KTP, NIB, Akta, SBU, Surat PKS, Penawaran Harga, dan dokumen
 * lain-lain nomornya boleh dikosongkan. Dokumen milik Tax dan Treasury tetap
 * wajib bernomor. Cerminan DocNumberRequired di server (vendor/rules.go).
 */
export function docNumberRequired(docType: string): boolean {
  if (docType.trim().toLowerCase() === "npwp") return true;
  return !isProcurementDoc(docType);
}

/**
 * Dokumen yang SELALU bermasa berlaku: Berlaku Sampai wajib begitu berkasnya
 * diunggah, Berlaku Dari opsional. Cerminan ExpiryDocTypes di server
 * (vendor/requireddocs.go) dan DOCS_NEED_EXPIRY di formulir registrasi.
 */
export const EXPIRY_DOC_TYPES = [
  "SKET Legalisir KPP",
  "Form DGT",
  "Surat Keterangan Domisili (SKD) / Certificate of Residence (COR)",
];

/**
 * Dokumen yang hanya punya Tanggal Terbit (disimpan di valid_from), tanpa masa
 * berlaku. Cerminan IssuedDateOnly di server dan DOCS_ISSUED_DATE_ONLY di
 * formulir registrasi, ditambah Surat PKS / Surat Penawaran Harga.
 */
export const ISSUED_DATE_ONLY_DOC_TYPES = [
  "NIB",
  "Akta Pendirian",
  "Surat Keterangan Non PKP",
  "Surat Pengukuhan PKP (SPPKP)",
  "Surat PKS",
  "Surat Penawaran Harga",
];

/**
 * Dokumen yang tidak ditanyai tanggal sama sekali — formulir registrasi pun
 * tidak menanyakannya. Objek pajak yang mewajibkan masa berlaku tetap
 * memunculkan kolomnya (lihat docDates).
 */
export const NO_DATE_DOC_TYPES = [
  "NPWP",
  "KTP",
  "Sertifikat Badan Usaha / Kompetensi Kerja (SBU)",
  "Bukti Setor PPh 0,5%",
  "Surat Pernyataan Software License",
  ...BANK_DOC_TYPES,
];

/**
 * Tanggal apa saja yang ditanyakan untuk satu dokumen, dan mana yang wajib.
 *
 *   "none"   tanpa tanggal (NPWP, KTP, buku rekening, …)
 *   "terbit" satu Tanggal Terbit (NIB, Akta, SPPKP, …)
 *   "masa"   Berlaku Dari + Berlaku Sampai (SKB, SKET, dokumen objek pajak
 *            bermasa berlaku, dan dokumen lain-lain yang namanya diketik
 *            sendiri — keduanya opsional untuk yang terakhir)
 *
 * fromRequired / toRequired = tuntutan dari data vendornya (server), mis. objek
 * pajak yang mensyaratkan masa berlaku. Tuntutan itu selalu menang: dokumen
 * yang biasanya tanpa tanggal tetap ditanyai bila objek pajaknya mewajibkan.
 */
export function docDates(
  docType: string,
  fromRequired?: boolean,
  toRequired?: boolean,
): { mode: "none" | "terbit" | "masa"; terbitWajib: boolean; dariWajib: boolean; sampaiWajib: boolean } {
  const t = docType.trim();
  const skb = Boolean(fromRequired) || validFromRequired(t);
  if (skb) return { mode: "masa", terbitWajib: false, dariWajib: true, sampaiWajib: true };
  if (toRequired || EXPIRY_DOC_TYPES.includes(t)) {
    return { mode: "masa", terbitWajib: false, dariWajib: false, sampaiWajib: true };
  }
  if (ISSUED_DATE_ONLY_DOC_TYPES.includes(t)) {
    return { mode: "terbit", terbitWajib: issuedDateRequired(t), dariWajib: false, sampaiWajib: false };
  }
  if (NO_DATE_DOC_TYPES.includes(t)) return { mode: "none", terbitWajib: false, dariWajib: false, sampaiWajib: false };
  return { mode: "masa", terbitWajib: false, dariWajib: false, sampaiWajib: false };
}
