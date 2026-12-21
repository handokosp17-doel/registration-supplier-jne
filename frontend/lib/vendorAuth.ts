// Helper sesi supplier untuk halaman /supplier dan form registrasi.
//
// Sesinya dibawa cookie HttpOnly jne_vendor yang dipasang backend saat login.
// Yang disimpan di sini (localStorage, lewat lib/session.ts) hanya penanda
// "sudah masuk" dan profil tampilan — bukan tokennya.

import { claimBrowser, clearSession, readSession, writeSession } from "./session";
import { apiFetch } from "./apiBase";

const VENDOR_SESSION_KEY = "jne_vendor_session";
export const VENDOR_PROFILE_KEY = "jne_vendor_profile";

export interface VendorProfile {
  email: string;
  name: string;
}

/** Apakah peramban ini sedang masuk sebagai supplier (menurut penandanya). */
export function hasVendorSession(): boolean {
  return readSession("supplier", VENDOR_SESSION_KEY) === "1";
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

/** Dipanggil setelah login supplier berhasil — cookie-nya sudah dipasang server. */
export function saveVendorSession(profile: VendorProfile) {
  // Masuk sebagai supplier mengakhiri sesi staf di peramban ini.
  claimBrowser("supplier");
  writeSession("supplier", VENDOR_SESSION_KEY, "1");
  writeSession("supplier", VENDOR_PROFILE_KEY, JSON.stringify(profile));
}

/** Keluar: hapus penanda, dan minta server menghapus cookie sesinya. */
export function clearVendorSession() {
  clearSession("supplier");
  void apiFetch("/api/auth/logout", { method: "POST", keepalive: true }).catch(() => {});
}

/**
 * fetch dengan cookie sesi supplier.
 * Melempar Error("SESSION_EXPIRED") saat sesi ditolak, supaya pemanggil
 * bisa langsung mengarahkan user ke halaman login.
 */
export async function vendorFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const res = await apiFetch(input, init);
  if (res.status === 401) {
    clearSession("supplier");
    throw new Error("SESSION_EXPIRED");
  }
  // Akun yang passwordnya dibuatkan tim internal ditolak backend di mana pun
  // sampai penggantinya dipilih. Pengalihannya dilakukan di sini, sekali, bukan
  // di tiap pemanggil: yang dijaga adalah aturan servernya, dan halaman mana
  // pun yang kebetulan memanggil lebih dulu harus berakhir di tempat yang sama.
  if (res.status === 403 && (await peekAction(res)) === "change_password") {
    if (typeof window !== "undefined") window.location.replace("/supplier/change-password");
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
 *   reset  — akun belum punya password, buat lewat "Lupa password"
 */
export type NextAction = "login" | "verify" | "resend" | "reset";

/** AuthError membawa saran langkah berikutnya, bukan sekadar pesan. */
export class AuthError extends Error {
  action?: NextAction;
  email?: string;
  /** Sisa detik sebelum boleh mencoba lagi; hanya terisi pada jawaban 429. */
  retryAfter?: number;

  constructor(message: string, action?: NextAction, email?: string, retryAfter?: number) {
    super(message);
    this.name = "AuthError";
    this.action = action;
    this.email = email;
    this.retryAfter = retryAfter;
  }
}

/** postJson memanggil endpoint publik dan melempar pesan error dari backend apa adanya. */
async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await apiFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    action?: NextAction;
    email?: string;
    retry_after?: number;
  };
  if (!res.ok) {
    throw new AuthError(data.error || "Terjadi kesalahan pada server", data.action, data.email, data.retry_after);
  }
  return data as T;
}

/** Cara masuk apa saja yang aktif di server ini. */
export interface AuthOptions {
  password: boolean;
  verification_required: boolean;
  min_password_length: number;
  allowed_email_domains: string[] | null;
  /** Umur kode aktivasi, dalam menit. */
  verification_ttl_minutes: number;
  /** Jeda antar permintaan kode, dalam detik. */
  resend_cooldown_seconds: number;
  /** Jeda antar permintaan tautan reset password, dalam detik. */
  reset_cooldown_seconds: number;
}

export function fetchAuthOptions(): Promise<AuthOptions> {
  return apiFetch("/api/auth/vendor/options").then((r) => r.json());
}

/** Respons login yang memberi sesi (cookie-nya dipasang server). */
interface SessionResponse {
  email: string;
  name: string;
  /** Akun yang passwordnya dibuatkan tim internal — wajib diganti dulu. */
  must_change_password?: boolean;
}

export interface LoginResult extends VendorProfile {
  mustChangePassword: boolean;
}

export async function loginWithPassword(email: string, password: string): Promise<LoginResult> {
  const data = await postJson<SessionResponse>("/api/auth/vendor/login", { email, password });
  const profile = { email: data.email, name: data.name };
  saveVendorSession(profile);
  return { ...profile, mustChangePassword: data.must_change_password === true };
}

/**
 * Mengganti password sendiri.
 *
 * Password lama tetap diminta sekalipun sesinya sudah sah — token yang
 * tertinggal di komputer bersama tidak boleh cukup untuk mengunci pemiliknya
 * keluar dari akunnya sendiri.
 */
export function changeOwnPassword(currentPassword: string, newPassword: string): Promise<{ message: string }> {
  return vendorJson("/api/vendor/password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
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

/**
 * Minta kode aktivasi baru.
 *
 * `retry_after` = jeda sebelum boleh minta lagi, dalam detik. Dikirim server
 * pada jawaban berhasil MAUPUN pada penolakan 429, supaya hitung mundur di
 * layar selalu memakai angka servernya — bukan tebakan klien yang bisa menyala
 * lebih cepat daripada yang diizinkan.
 */
export function resendVerification(email: string): Promise<{ message: string; retry_after?: number }> {
  return postJson("/api/auth/vendor/resend", { email });
}

/**
 * Minta tautan reset password. Jawabannya sama untuk email terdaftar maupun
 * tidak; `retry_after` = jeda sebelum tombolnya boleh ditekan lagi.
 */
export function requestPasswordReset(email: string): Promise<{ message: string; retry_after?: number }> {
  return postJson("/api/auth/vendor/forgot", { email });
}

/** Akun mana yang akan diubah oleh sebuah tautan reset. */
export async function resetTokenInfo(token: string): Promise<{ email: string; name: string }> {
  const res = await apiFetch(`/api/auth/vendor/reset-info?token=${encodeURIComponent(token)}`);
  const data = (await res.json().catch(() => ({}))) as { error?: string; email?: string; name?: string };
  if (!res.ok) throw new AuthError(data.error || "Tautan reset tidak berlaku atau sudah kedaluwarsa.");
  return { email: data.email ?? "", name: data.name ?? "" };
}

/**
 * Memasang password baru. TIDAK memberi sesi — lihat catatan di
 * VendorResetPassword pada server.
 *
 * Sempat menyimpan sesi di sini dengan alasan "pemilik tautan sudah terbukti
 * bisa membuka inbox-nya". Itu membuat membuka email setara dengan masuk:
 * tautan yang diteruskan, atau perangkat pinjaman yang masih membuka inbox,
 * berakhir sebagai sesi penuh. Sekarang pengguna masuk sendiri dengan password
 * yang baru saja ia buat — sekaligus membuktikan ia benar mengingatnya.
 */
export async function resetPassword(token: string, password: string): Promise<{ email: string }> {
  const data = await postJson<{ email: string }>("/api/auth/vendor/reset", { token, password });
  return { email: data.email };
}
