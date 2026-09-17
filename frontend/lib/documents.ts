// Utilitas berkas dokumen: menentukan jenisnya dan menyusun URL aksesnya.
//
// Dokumen disimpan dengan nama acak (stored_name) dan hanya bisa diakses dengan
// token. Ada dua pintu berbeda:
//   staf     → /api/files/<stored_name>
//   supplier → /api/vendor/files/<stored_name>   (kepemilikan diperiksa server)

import { apiUrl } from "./apiBase";

// Penentu jenis berkas tinggal di berkas tersendiri supaya bisa diimpor
// pemeriksa aturan yang berjalan di Node polos — lihat catatan di sana. Yang di
// sini memerlukan apiBase, dan itulah yang membuat berkas ini tidak bisa
// diimpor tanpa perkakas Next.js.
export { kindOf, extensionLabel } from "./fileKind";
export type { FileKind } from "./fileKind";

/** URL dokumen untuk staf JNE. */
export function staffFileUrl(storedName: string, token: string): string {
  return apiUrl(`/api/files/${encodeURIComponent(storedName)}?token=${encodeURIComponent(token)}`);
}

/** URL dokumen untuk supplier — server memeriksa kepemilikannya. */
export function vendorFileUrl(storedName: string, token: string): string {
  return apiUrl(`/api/vendor/files/${encodeURIComponent(storedName)}?token=${encodeURIComponent(token)}`);
}
