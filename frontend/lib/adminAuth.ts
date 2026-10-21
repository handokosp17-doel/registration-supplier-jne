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

/** Keluar: hapus penanda, dan minta server menghapus cookie sesinya. */
export function clearAdminSession() {
  clearSession("staff");
  void apiFetch("/api/auth/logout", { method: "POST", keepalive: true }).catch(() => {});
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
