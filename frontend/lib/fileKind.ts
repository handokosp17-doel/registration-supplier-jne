// Jenis berkas dari namanya — dan hanya itu.
//
// Berdiri sendiri TANPA satu pun impor, dengan alasan yang sama seperti
// lib/fieldColumns.ts: berkas ini diimpor scripts/check-rules yang berjalan di
// Node polos, dan Node tidak mengenal alias "@/" maupun impor tanpa ekstensi.
// Pemeriksa yang tidak bisa mengimpor kode aslinya akhirnya menyalin isinya,
// dan salinan itulah yang nanti basi tanpa ada yang tahu.
//
// lib/documents.ts mengekspor ulang keduanya, jadi pemanggil lama tidak berubah.

export type FileKind = "image" | "pdf" | "other";

/** Ekstensi yang bisa ditampilkan langsung sebagai gambar. */
const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp"]);

/**
 * kindOf menentukan cara menampilkan sebuah berkas dari ekstensinya.
 *
 * Yang bukan gambar dan bukan PDF tidak bisa dirender peramban tanpa pustaka
 * tambahan — DOC dan DOCX di antaranya — jadi satu-satunya jalan yang jujur
 * untuk keduanya adalah tautan unduh.
 */
export function kindOf(fileName: string): FileKind {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (ext === "pdf") return "pdf";
  return "other";
}

/**
 * Label singkat jenis berkas, untuk dokumen yang tidak bisa dipratinjau.
 *
 * Berkas tanpa titik sama sekali tidak punya ekstensi — dan `split(".").pop()`
 * pada "suratpks" menjawab "suratpks", bukan kosong. Tanpa penjagaan ini,
 * lencana kecil di sebelah tautan unduh berisi nama berkasnya sendiri dalam
 * huruf besar, seolah itu jenis berkasnya.
 */
export function extensionLabel(fileName: string): string {
  const potong = fileName.split(".");
  if (potong.length < 2) return "Berkas";
  const ext = potong.pop()?.toUpperCase() ?? "";
  // Ekstensi yang terlalu panjang bukan ekstensi; ia bagian nama yang kebetulan
  // ada titiknya, mis. "PT Maju Jaya. Akta Pendirian".
  return ext && ext.length <= 5 ? ext : "Berkas";
}
