// Alamat area internal staf JNE.
//
// Halaman staf tidak duduk di URL yang mudah ditebak seperti /admin, dan tidak
// pernah ditautkan dari halaman publik.
//
// PENTING — ini penyamaran, bukan pengaman. Yang benar-benar melindungi data
// tetap login staf dan pemeriksaan token di backend. URL yang sulit ditebak hanya
// mengurangi kemungkinan orang tersasar ke sana, dan menghindari memberi tahu
// supplier bahwa ada pintu internal. Jangan pernah mengandalkannya sebagai
// satu-satunya lapisan.
//
// ---------------------------------------------------------------------------
// Dibaca saat BERJALAN, tidak ditanam saat build
//
// Dulu nilainya NEXT_PUBLIC_STAFF_PATH, yang oleh Next.js ditanam ke JavaScript
// browser saat build. Akibatnya alamat konsol ikut terkirim ke setiap supplier
// yang membuka formulir registrasi, dan ikut terbawa di dalam image Docker.
//
// Sekarang tidak ada satu pun file build yang memuat nilainya:
//
//   server (proxy.ts, render halaman staf) → process.env.STAFF_PATH, dibaca
//       saat permintaan masuk. Halaman staf dirender per permintaan
//       (app/internal/layout.tsx memanggil connection()), jadi tidak ada HTML
//       staf yang disiapkan saat build.
//   browser → segmen pertama URL yang sedang dibuka. staffUrl() hanya dipanggil
//       di halaman staf, dan halaman staf selalu dibuka lewat /<STAFF_PATH>/…
//       — jadi segmen itu ADALAH alamatnya, tanpa perlu dikirim terpisah.
//
// Nama variabel lama (NEXT_PUBLIC_STAFF_PATH) masih diterima di server supaya
// .env.local lama dan setelan Vercel tetap jalan. Ia dibaca lewat kunci dinamis
// (LEGACY_KEY) dengan sengaja: Next.js hanya menanam process.env.NEXT_PUBLIC_X
// yang ditulis harfiah, sedangkan pembacaan lewat variabel tidak ikut ditanam.

/** Alamat bawaan bila STAFF_PATH tidak diisi — backend memperingatkannya di produksi. */
const DEFAULT_STAFF_PATH = "staff-console";

const LEGACY_KEY = ["NEXT_PUBLIC", "STAFF_PATH"].join("_");

function clean(v: string | undefined): string {
  return (v ?? "").trim().replace(/^\/+|\/+$/g, "");
}

/**
 * Alamat konsol dari environment. Hanya bermakna di SERVER — di browser
 * process.env tidak berisi apa pun.
 */
export function staffPathFromEnv(): string {
  return clean(process.env.STAFF_PATH) || clean(process.env[LEGACY_KEY]) || DEFAULT_STAFF_PATH;
}

/** Segmen pertama URL area staf, tanpa garis miring. */
export function staffBase(): string {
  if (typeof window === "undefined") return staffPathFromEnv();
  return window.location.pathname.split("/")[1] || DEFAULT_STAFF_PATH;
}

/**
 * staffUrl menyusun tautan di dalam area staf. Panggil HANYA dari halaman
 * staf (lihat catatan di atas).
 *
 *   staffUrl()                     → /<path>
 *   staffUrl("/login")             → /<path>/login
 *   staffUrl(`/registrations/${id}`) → /<path>/registrations/<id>
 */
export function staffUrl(subPath = ""): string {
  return `/${staffBase()}${subPath}`;
}
