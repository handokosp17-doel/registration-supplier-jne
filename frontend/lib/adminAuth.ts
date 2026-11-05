// Helper sesi staf JNE (admin & reviewer), dipakai halaman di bawah /admin.
// Bentuknya sengaja dibuat mirip vendorAuth.ts supaya keduanya mudah dibaca berdampingan.
//
// Sesinya dibawa cookie HttpOnly jne_staff yang dipasang backend saat login.
// Yang disimpan di sini (sessionStorage, lewat lib/session.ts) hanya penanda
// bahwa peramban ini sedang masuk sebagai staf — bukan tokennya.

import { claimBrowser, clearSession, readSession, writeSession } from "./session";
import { apiFetch } from "./apiBase";
import { staffUrl } from "./staffPath";

const ADMIN_SESSION_KEY = "jne_admin_session";

/** Apakah peramban ini sedang masuk sebagai staf (menurut penandanya). */
export function hasAdminSession(): boolean {
  return readSession("staff", ADMIN_SESSION_KEY) === "1";
}

/** Dipanggil setelah login staf berhasil — cookie-nya sudah dipasang server. */
export function markAdminSession() {
  // Masuk sebagai staf mengakhiri sesi supplier di peramban ini.
  claimBrowser("staff");
  writeSession("staff", ADMIN_SESSION_KEY, "1");
}

/**
 * Keluar: hapus penanda, dan minta server menghapus cookie sesinya.
 *
 * Pindah ke halaman login SESUDAH janji ini selesai. Halaman login memulihkan
 * sesi dari cookie (restoreAdminSession); bila cookie-nya belum terhapus saat
 * halaman itu bertanya, staf yang baru menekan Logout diantar balik ke
 * dashboard.
 */
export function clearAdminSession(): Promise<void> {
  clearSession("staff");
  return apiFetch("/api/auth/logout", { method: "POST", keepalive: true })
    .then(() => undefined)
    .catch(() => undefined);
}

/**
 * Memulihkan penanda sesi dari server.
 *
 * Penandanya tinggal di sessionStorage, jadi tab baru — atau alamat yang
 * diketik ulang — tidak membawanya, padahal cookie sesinya masih berlaku di
 * peramban yang sama. Tanpa ini, staf yang masih masuk dilempar ke halaman
 * login seakan sudah keluar.
 *
 * Yang memutuskan tetap server: /api/auth/me hanya menjawab 200 untuk cookie
 * staf yang sah DAN akun yang masih aktif dengan role yang sama (lihat
 * auth.staffSessionValid). Selain itu penandanya dihapus dan hasilnya null.
 */
export async function restoreAdminSession(): Promise<{ mustChangePassword: boolean } | null> {
  try {
    const res = await apiFetch("/api/auth/me", { cache: "no-store" });
    if (!res.ok) {
      clearSession("staff");
      return null;
    }
    const data = (await res.json().catch(() => ({}))) as { must_change_password?: boolean };
    markAdminSession();
    return { mustChangePassword: Boolean(data.must_change_password) };
  } catch {
    return null;
  }
}

/**
 * Tujuan sesudah login (?next=), hanya bila aman: alamat satu-asal di dalam
 * area staf. Selain itu null — termasuk "//situs-lain", "/\\situs-lain",
 * dan "https://…". Tanpa penyaringan ini ?next= menjadi open redirect: tautan
 * login asli JNE yang mengantar staf ke halaman tiruan sesudah masuk.
 */
export function safeStaffNext(raw: string | null): string | null {
  if (!raw || typeof window === "undefined") return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  let url: URL;
  try {
    url = new URL(raw, window.location.origin);
  } catch {
    return null;
  }
  if (url.origin !== window.location.origin) return null;
  const gate = staffUrl();
  if (url.pathname !== gate && !url.pathname.startsWith(gate + "/")) return null;
  // Kembali ke halaman login atau aktivasi tidak ada artinya.
  if (url.pathname.startsWith(staffUrl("/login")) || url.pathname.startsWith(staffUrl("/activate"))) return null;
  return url.pathname + url.search;
}

/**
 * fetch dengan cookie sesi staf.
 * Melempar Error("SESSION_EXPIRED") saat sesi ditolak, supaya pemanggil bisa
 * langsung mengembalikan pengguna ke layar login.
 */
export async function adminFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const res = await apiFetch(input, init);
  if (res.status === 401) {
    clearSession("staff");
    throw new Error("SESSION_EXPIRED");
  }
  // Sama seperti vendorFetch: akun yang masih memakai password default ditolak
  // backend di semua rute sampai passwordnya diganti, jadi pengalihannya
  // cukup di satu tempat ini.
  if (res.status === 403 && (await peekAction(res)) === "change_password") {
    if (typeof window !== "undefined") window.location.replace(staffUrl("/change-password"));
    throw new Error("MUST_CHANGE_PASSWORD");
  }
  return res;
}

/** Membaca field "action" dari jawaban error tanpa menghabiskan body aslinya. */
async function peekAction(res: Response): Promise<string | undefined> {
  try {
    const data = (await res.clone().json()) as { action?: string };
    return data.action;
  } catch {
    return undefined;
  }
}

/** Staf mengganti passwordnya sendiri. Sesinya diakhiri server sesudahnya. */
export async function changeStaffPassword(currentPassword: string, newPassword: string): Promise<void> {
  await adminJson("/api/auth/password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
  clearSession("staff");
}

/** adminFetch + parsing JSON + pesan error dari backend. */
export async function adminJson<T>(input: string, init: RequestInit = {}): Promise<T> {
  const res = await adminFetch(input, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || "Terjadi kesalahan pada server");
  return data as T;
}

/** Menandai apakah error berasal dari sesi yang berakhir. */
export function isSessionExpired(err: unknown): boolean {
  return err instanceof Error && err.message === "SESSION_EXPIRED";
}
