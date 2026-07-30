// Alamat area internal staf JNE.
//
// Halaman staf tidak duduk di URL yang mudah ditebak seperti /admin, dan tidak
// pernah ditautkan dari halaman publik. Alamatnya diambil dari environment
// (NEXT_PUBLIC_STAFF_PATH), jadi nilainya tidak ikut tersimpan di repositori dan
// bisa berbeda antara dev dan produksi.
//
// PENTING — ini penyamaran, bukan pengaman. Yang benar-benar melindungi data
// tetap login staf dan pemeriksaan token di backend. URL yang sulit ditebak hanya
// mengurangi kemungkinan orang tersasar ke sana, dan menghindari memberi tahu
// supplier bahwa ada pintu internal. Jangan pernah mengandalkannya sebagai
// satu-satunya lapisan.

/** Segmen pertama URL area staf, tanpa garis miring. */
export const STAFF_PATH = process.env.NEXT_PUBLIC_STAFF_PATH || "staff-console";

/**
 * staffUrl menyusun tautan di dalam area staf.
 *
 *   staffUrl()                     → /<path>
 *   staffUrl("/login")             → /<path>/login
 *   staffUrl(`/registrations/${id}`) → /<path>/registrations/<id>
 */
export function staffUrl(subPath = ""): string {
  return `/${STAFF_PATH}${subPath}`;
}
