// Helper sesi staf JNE (admin & reviewer), dipakai halaman di bawah /admin.
// Bentuknya sengaja dibuat mirip vendorAuth.ts supaya keduanya mudah dibaca berdampingan.
//
// Tempat penyimpanannya diatur lib/session.ts — sesi staf tinggal di
// sessionStorage, terpisah dari sesi supplier.

import { claimBrowser, clearSession, readSession, writeSession } from "./session";
import { apiUrl } from "./apiBase";

export const ADMIN_TOKEN_KEY = "jne_admin_token";

export function getAdminToken(): string | null {
  return readSession("staff", ADMIN_TOKEN_KEY);
}

export function saveAdminToken(token: string) {
  // Masuk sebagai staf mengakhiri sesi supplier di peramban ini.
  claimBrowser("staff");
  writeSession("staff", ADMIN_TOKEN_KEY, token);
}

export function clearAdminSession() {
  clearSession("staff");
}

/**
 * fetch dengan Authorization header staf.
 * Melempar Error("SESSION_EXPIRED") saat token ditolak, supaya pemanggil bisa
 * langsung mengembalikan pengguna ke layar login.
 */
export async function adminFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = getAdminToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const res = await fetch(apiUrl(input), { ...init, headers });
  if (res.status === 401) {
    clearAdminSession();
    throw new Error("SESSION_EXPIRED");
  }
  return res;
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
