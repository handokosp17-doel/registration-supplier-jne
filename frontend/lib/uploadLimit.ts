// Batas ukuran berkas unggahan — cerminan sisi server.
//
// Berdiri sendiri TANPA satu pun impor, dengan alasan yang sama seperti
// lib/fieldColumns.ts dan lib/fileKind.ts: berkas ini diimpor scripts/check-rules
// yang berjalan di Node polos, dan pemeriksa yang tidak bisa mengimpor kode
// aslinya akhirnya menyalin isinya.
//
// Angkanya HARUS sama dengan maxDocumentSize di backend/internal/vendor/document.go
// dan maxUploadBytes di backend/internal/importer/handler.go. Ada aturan di
// check-rules yang membandingkan ketiganya dan gagal bila salah satunya bergeser
// — karena batas klien yang lebih longgar berarti supplier menunggu unggahan
// 40 MB selesai hanya untuk ditolak di ujung, dan yang lebih ketat berarti
// berkas sah ditolak tanpa sebab yang bisa dijelaskan.

/** 10 MB, dalam byte. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Ukuran berkas dalam satuan yang enak dibaca. */
export function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * true bila berkas melebihi batas.
 *
 * Diperiksa SEJAK DIPILIH, bukan saat dikirim. Berkas 40 MB yang baru ditolak
 * setelah diunggah berarti supplier menunggu unggahan selesai untuk sesuatu
 * yang sudah bisa dijawab seketika — dan di sambungan seluler, menunggunya
 * bisa satu menit penuh.
 *
 * Yang dikembalikan hanya jawaban ya/tidak, bukan kalimatnya. Kalimatnya
 * dirakit komponen yang menampilkannya, lewat penerjemah — kalimat yang dirakit
 * di sini akan lolos dari pemeriksa kamus dan selamanya berbahasa Indonesia.
 */
export function isTooLarge(file: File | null): boolean {
  return file !== null && file.size > MAX_UPLOAD_BYTES;
}
