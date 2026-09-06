// Utilitas berkas dokumen: menentukan jenisnya dan menyusun URL aksesnya.
//
// Dokumen disimpan dengan nama acak (stored_name) dan hanya bisa diakses dengan
// token. Ada dua pintu berbeda:
//   staf     → /api/files/<stored_name>
//   supplier → /api/vendor/files/<stored_name>   (kepemilikan diperiksa server)

import { apiUrl } from "./apiBase";

export type FileKind = "image" | "pdf" | "other";

/** Ekstensi yang bisa ditampilkan langsung sebagai gambar. */
const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp"]);

/** kindOf menentukan cara menampilkan sebuah berkas dari ekstensinya. */
export function kindOf(fileName: string): FileKind {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (ext === "pdf") return "pdf";
  return "other";
}

/** Label singkat jenis berkas, untuk dokumen yang tidak bisa dipratinjau. */
export function extensionLabel(fileName: string): string {
  const ext = fileName.split(".").pop()?.toUpperCase() ?? "";
  return ext || "Berkas";
}

/** URL dokumen untuk staf JNE. */
export function staffFileUrl(storedName: string, token: string): string {
  return apiUrl(`/api/files/${encodeURIComponent(storedName)}?token=${encodeURIComponent(token)}`);
}

/** URL dokumen untuk supplier — server memeriksa kepemilikannya. */
export function vendorFileUrl(storedName: string, token: string): string {
  return apiUrl(`/api/vendor/files/${encodeURIComponent(storedName)}?token=${encodeURIComponent(token)}`);
}
