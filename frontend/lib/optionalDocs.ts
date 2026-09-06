// Dokumen yang BOLEH dilampirkan, tetapi tidak wajib.
//
// Aturannya dipakai dua tempat yang sebelumnya tidak saling tahu:
//
//   - formulir registrasi, untuk menampilkan slotnya sejak awal
//   - halaman registrasi supplier, untuk menawarkannya belakangan bila dulu
//     dilewati
//
// Sebelum berkas ini ada, aturannya hanya hidup di formulir. Akibatnya dokumen
// opsional yang dilewati saat mendaftar tidak pernah muncul lagi di mana pun —
// tidak ada baris dokumennya di database, dan tidak ada yang tahu bahwa
// seharusnya ada. Supplier yang kemudian punya Akta Pendirian tidak punya jalan
// melampirkannya.
//
// Dokumen WAJIB tidak ada di sini dengan sengaja: registrasi tidak bisa dikirim
// tanpanya, jadi ia selalu sudah ada sebagai baris dokumen.

export const DOC_AKTA = "Akta Pendirian";
export const DOC_NON_PKP = "Surat Keterangan Non PKP";
export const DOC_DGT = "Form DGT";
export const DOC_SKD = "Surat Keterangan Domisili (SKD) / Certificate of Residence (COR)";

/** Keadaan supplier yang menentukan dokumen opsional mana yang berlaku. */
export interface DocContext {
  /** Kode ISO negara supplier. */
  country: string;
  /** "Corporate" atau "Individual". */
  recordType: string;
  /** "PKP" atau "Non-PKP". */
  pkpStatus: string;
  /** true bila ada objek pajak berkategori Badan. */
  anyBadan: boolean;
}

/**
 * Dokumen opsional yang berlaku untuk supplier ini.
 *
 * Urutannya tetap supaya daftar di formulir dan di halaman detail tampil dalam
 * susunan yang sama — dua urutan berbeda untuk daftar yang sama membuat orang
 * mengira isinya juga berbeda.
 */
export function optionalDocsFor(ctx: DocContext): string[] {
  const out: string[] = [];

  if (ctx.country && ctx.country !== "ID") {
    // Vendor luar negeri tidak punya dokumen Indonesia. Yang menggantikannya
    // menentukan tarif potong: tanpa DGT dan SKD/COR yang sah, PPh Pasal 26
    // dipotong penuh 20% — dan itu keputusan yang boleh diambil supplier.
    out.push(DOC_DGT, DOC_SKD);
    return out;
  }

  // Sebagian badan usaha (CV lama, firma) tidak punya akta dalam bentuk yang
  // bisa diunggah, jadi ia tidak pernah menahan pendaftaran.
  if (ctx.recordType === "Corporate" || ctx.anyBadan) out.push(DOC_AKTA);

  // Non-PKP: wajib untuk badan, opsional untuk perorangan — perorangan kerap
  // tidak punya suratnya sama sekali.
  if (ctx.pkpStatus !== "PKP" && ctx.recordType !== "Corporate") out.push(DOC_NON_PKP);

  return out;
}
