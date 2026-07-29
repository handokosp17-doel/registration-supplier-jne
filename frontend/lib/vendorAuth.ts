// Helper token supplier (hasil login Google) untuk dipakai di halaman /vendor dan form registrasi.

export const VENDOR_TOKEN_KEY = "jne_vendor_token";
export const VENDOR_PROFILE_KEY = "jne_vendor_profile";

export interface VendorProfile {
  email: string;
  name: string;
}

export function getVendorToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(VENDOR_TOKEN_KEY);
}

export function getVendorProfile(): VendorProfile | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(VENDOR_PROFILE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as VendorProfile;
  } catch {
    return null;
  }
}

export function saveVendorSession(token: string, profile: VendorProfile) {
  localStorage.setItem(VENDOR_TOKEN_KEY, token);
  localStorage.setItem(VENDOR_PROFILE_KEY, JSON.stringify(profile));
}

export function clearVendorSession() {
  localStorage.removeItem(VENDOR_TOKEN_KEY);
  localStorage.removeItem(VENDOR_PROFILE_KEY);
}

/**
 * fetch dengan Authorization header supplier.
 * Melempar Error("SESSION_EXPIRED") saat token ditolak, supaya pemanggil
 * bisa langsung mengarahkan user ke halaman login.
 */
export async function vendorFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = getVendorToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(input, { ...init, headers });
  if (res.status === 401) {
    clearVendorSession();
    throw new Error("SESSION_EXPIRED");
  }
  return res;
}

/** vendorFetch + parsing JSON + pesan error dari backend. */
export async function vendorJson<T>(input: string, init: RequestInit = {}): Promise<T> {
  const res = await vendorFetch(input, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || "Terjadi kesalahan pada server");
  return data as T;
}
