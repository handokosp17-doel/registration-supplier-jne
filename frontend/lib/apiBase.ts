// Ke mana panggilan /api/* ditujukan.
//
// Ada dua susunan penempatan, dan berkas ini satu-satunya tempat yang
// membedakannya:
//
//   Satu asal (lokal, Docker, satu server)
//     NEXT_PUBLIC_API_URL kosong. URL tetap relatif — "/api/vendors" — dan
//     rewrite di next.config.ts meneruskannya ke backend. Browser hanya
//     mengenal satu origin, jadi tidak ada CORS sama sekali.
//
//   Dua asal (frontend di Vercel, backend di Railway)
//     NEXT_PUBLIC_API_URL diisi alamat backend. Browser memanggilnya langsung,
//     dan backend mengizinkannya lewat ALLOWED_ORIGIN.
//
// Susunan kedua bukan selera. Vercel membatasi body permintaan 4,5 MB, sedangkan
// aplikasi ini menerima dokumen sampai 10 MB — foto KTP atau akta dari ponsel
// rutin melewatinya. Selama unggahan menumpang rewrite Vercel, berkas sebesar
// itu ditolak sebelum sampai ke backend, dengan galat yang tidak berasal dari
// aplikasi ini dan karena itu tidak bisa dijelaskan kepada supplier. Memanggil
// backend langsung membuat Vercel tidak pernah menyentuh isinya.
//
// NEXT_PUBLIC_ wajib: nilainya dibaca di browser. Ini alamat publik, bukan
// rahasia — ia memang akan terlihat di panel jaringan peramban.

/**
 * Alamat backend, sudah dinormalkan. Kosong = satu asal.
 *
 * Dua hal dipotong dari nilai yang diisi orang:
 *
 *   garis miring di ujung — sepele, dan sudah lama ditangani
 *   "/api" di ujung       — tidak sepele
 *
 * Yang kedua adalah kekeliruan yang wajar dilakukan: alamat endpoint-nya
 * memang berawalan /api, jadi menuliskannya ikut ke dalam variabel ini terasa
 * benar. Akibatnya setiap panggilan menjadi /api/api/... dan SELURUH endpoint
 * menjawab 404 — termasuk login, jadi gejalanya "aplikasi tidak bisa dipakai
 * sama sekali" tanpa satu pun petunjuk yang menyebut variabel ini.
 *
 * Dipotong, bukan ditolak: menolak berarti aplikasinya mati sampai ada yang
 * membetulkan setelan di Vercel, padahal maksud pengisinya sudah jelas.
 * Peringatan di konsol yang mengingatkan nilainya tetap perlu dibetulkan.
 */
const BASE = normalizeBase(process.env.NEXT_PUBLIC_API_URL ?? "");

function normalizeBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  const tanpaApi = trimmed.replace(/\/api$/i, "");
  if (tanpaApi !== trimmed && typeof console !== "undefined") {
    console.warn(
      `NEXT_PUBLIC_API_URL berakhiran "/api" (${trimmed}). ` +
        `Bagian itu diabaikan — isi cukup sampai nama host: ${tanpaApi}`
    );
  }
  return tanpaApi;
}

/**
 * URL penuh sebuah endpoint API.
 *
 * Menerima path yang diawali "/api/". Path lain dikembalikan apa adanya, supaya
 * fungsi ini aman dipanggil untuk apa pun tanpa perlu memeriksa lebih dulu.
 */
export function apiUrl(path: string): string {
  if (!BASE || !path.startsWith("/api/")) return path;
  return BASE + path;
}

/** true bila frontend dan backend berada di origin berbeda. */
export const isCrossOrigin = BASE !== "";

/**
 * Header penanda permintaan dari portal ini. Backend menolak POST/PUT/DELETE
 * tanpanya (router.csrfGuard): sesi dibawa cookie yang ikut otomatis, dan
 * header khusus inilah yang tidak bisa dipalsukan form di situs lain.
 */
export const CSRF_HEADER = "X-Requested-With";
export const CSRF_VALUE = "jne-portal";

/**
 * fetch ke API dengan cookie sesi dan header CSRF.
 *
 * credentials: "include" supaya cookie HttpOnly ikut juga saat backend berada
 * di origin lain (NEXT_PUBLIC_API_URL diisi). Pada satu asal nilainya sama
 * saja dengan bawaan peramban.
 */
export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set(CSRF_HEADER, CSRF_VALUE);
  return fetch(apiUrl(path), { ...init, headers, credentials: "include" });
}
