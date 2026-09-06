// Helper token supplier (hasil login Google) untuk dipakai di halaman /vendor dan form registrasi.
//
// Tempat penyimpanannya diatur lib/session.ts — sesi supplier tinggal di
// localStorage, terpisah dari sesi staf.

import { claimBrowser, clearSession, readSession, writeSession } from "./session";
import { apiUrl } from "./apiBase";

export const VENDOR_TOKEN_KEY = "jne_vendor_token";
export const VENDOR_PROFILE_KEY = "jne_vendor_profile";

export interface VendorProfile {
  email: string;
  name: string;
}

export function getVendorToken(): string | null {
  return readSession("supplier", VENDOR_TOKEN_KEY);
}

export function getVendorProfile(): VendorProfile | null {
  const raw = readSession("supplier", VENDOR_PROFILE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as VendorProfile;
  } catch {
    return null;
  }
}

export function saveVendorSession(token: string, profile: VendorProfile) {
  // Masuk sebagai supplier mengakhiri sesi staf di peramban ini.
  claimBrowser("supplier");
  writeSession("supplier", VENDOR_TOKEN_KEY, token);
  writeSession("supplier", VENDOR_PROFILE_KEY, JSON.stringify(profile));
}

export function clearVendorSession() {
  clearSession("supplier");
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
  const res = await fetch(apiUrl(input), { ...init, headers });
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

// ================= Endpoint akun (tanpa token) =================

/**
 * Saran langkah berikutnya dari backend.
 *   login  — email sudah terdaftar dan aktif, tinggal masuk
 *   verify — akun ada tapi belum diaktifkan, minta kode aktivasi
 *   resend — kode kedaluwarsa atau hangus, perlu kode baru
 *   google — akun dibuat lewat Google, belum punya password
 */
export type NextAction = "login" | "verify" | "resend" | "google";

/** AuthError membawa saran langkah berikutnya, bukan sekadar pesan. */
export class AuthError extends Error {
  action?: NextAction;
  email?: string;

  constructor(message: string, action?: NextAction, email?: string) {
    super(message);
    this.name = "AuthError";
    this.action = action;
    this.email = email;
  }
}

/** postJson memanggil endpoint publik dan melempar pesan error dari backend apa adanya. */
async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(apiUrl(url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    action?: NextAction;
    email?: string;
  };
  if (!res.ok) {
    throw new AuthError(data.error || "Terjadi kesalahan pada server", data.action, data.email);
  }
  return data as T;
}

/** Cara masuk apa saja yang aktif di server ini. */
export interface AuthOptions {
  google: boolean;
  password: boolean;
  verification_required: boolean;
  min_password_length: number;
  allowed_email_domains: string[] | null;
}

export function fetchAuthOptions(): Promise<AuthOptions> {
  return fetch(apiUrl("/api/auth/vendor/options")).then((r) => r.json());
}

/** Respons login/reset yang langsung memberi sesi. */
interface SessionResponse {
  token: string;
  email: string;
  name: string;
}

export async function loginWithPassword(email: string, password: string): Promise<VendorProfile> {
  const data = await postJson<SessionResponse>("/api/auth/vendor/login", { email, password });
  const profile = { email: data.email, name: data.name };
  saveVendorSession(data.token, profile);
  return profile;
}

export interface RegisterResult {
  verification_required: boolean;
  email: string;
  message: string;
}

/**
 * Mendaftarkan akun baru.
 *
 * Pendaftaran tidak pernah langsung memberi sesi — setelah akunnya aktif,
 * pengguna masuk sendiri lewat form login.
 */
export function registerWithPassword(name: string, email: string, password: string): Promise<RegisterResult> {
  return postJson("/api/auth/vendor/register", { name, email, password });
}

/** Mengaktifkan akun dengan kode 6 digit dari email. Tidak menerbitkan sesi. */
export function verifyAccountCode(email: string, code: string): Promise<{ verified: boolean; message: string }> {
  return postJson("/api/auth/vendor/verify", { email, code });
}

export function resendVerification(email: string): Promise<{ message: string }> {
  return postJson("/api/auth/vendor/resend", { email });
}

export function requestPasswordReset(email: string): Promise<{ message: string }> {
  return postJson("/api/auth/vendor/forgot", { email });
}

export async function resetPassword(token: string, password: string): Promise<VendorProfile> {
  const data = await postJson<SessionResponse>("/api/auth/vendor/reset", { token, password });
  const profile = { email: data.email, name: data.name };
  saveVendorSession(data.token, profile);
  return profile;
}
