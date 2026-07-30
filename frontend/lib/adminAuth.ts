// Helper sesi staf JNE (admin & reviewer), dipakai halaman di bawah /admin.
// Bentuknya sengaja dibuat mirip vendorAuth.ts supaya keduanya mudah dibaca berdampingan.

export const ADMIN_TOKEN_KEY = "jne_admin_token";

export function getAdminToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ADMIN_TOKEN_KEY);
}

export function saveAdminToken(token: string) {
  localStorage.setItem(ADMIN_TOKEN_KEY, token);
}

export function clearAdminSession() {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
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

  const res = await fetch(input, { ...init, headers });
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
