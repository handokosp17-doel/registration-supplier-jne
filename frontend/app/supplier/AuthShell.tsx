"use client";

// Kerangka kartu untuk seluruh halaman autentikasi supplier: masuk, daftar,
// aktivasi, lupa password, dan reset password.
//
// Tiap langkah punya halaman sendiri (URL-nya jelas dan tombol back berfungsi),
// tetapi tampilannya sama — jadi bagian yang berulang dikumpulkan di sini.

import { useState } from "react";
import Image from "next/image";
import PublicNavbar from "@/components/PublicNavbar";
import { useI18n } from "@/lib/i18n";
import { apiUrl } from "@/lib/apiBase";

export default function AuthShell({
  title,
  subtitle,
  notice,
  error,
  errorAction,
  children,
  footer,
}: {
  title: string;
  subtitle: React.ReactNode;
  /** Pesan hijau, mis. "kode sudah dikirim". */
  notice?: string;
  /** Pesan merah dari server. */
  error?: string;
  /** Tautan tindak lanjut di dalam kotak error, mis. "Kirim kode baru". */
  errorAction?: React.ReactNode;
  children: React.ReactNode;
  /** Baris tautan di bawah kartu, mis. "Belum punya akun? Daftar". */
  footer?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-jne-bg">
      {/* Navbar yang sama dipakai beranda dan seluruh halaman autentikasi. */}
      <PublicNavbar />

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm animate-fade-in">
          <div className="rounded-2xl border border-jne-border bg-white p-6 shadow-sm sm:p-8">
            <div className="mb-6 flex flex-col items-center text-center">
              <Image
                src="/jne-logo.svg"
                alt="JNE Express"
                width={120}
                height={44}
                priority
                className="h-10 w-auto"
              />
              <h1 className="mt-4 text-lg font-bold text-jne-navy">{title}</h1>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">{subtitle}</p>
            </div>

            {notice && (
              <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium leading-relaxed text-emerald-800">
                {notice}
              </div>
            )}

            {error && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium leading-relaxed text-jne-red">
                {error}
                {errorAction}
              </div>
            )}

            {children}

            {footer && (
              <div className="mt-6 border-t border-jne-border/60 pt-4 text-center text-xs text-zinc-500">{footer}</div>
            )}
          </div>

          {/* Sengaja tidak ada tautan ke area internal staf di sini. Halaman ini
              dilihat supplier, dan tidak ada gunanya memberi tahu mereka bahwa ada
              pintu internal — apalagi alamatnya memang disamarkan. */}
        </div>
      </main>
    </div>
  );
}

// ================= Elemen form yang dipakai bersama =================

export const authInputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";

export function Labeled({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-zinc-500">{label}</span>
      {children}
      {hint && <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{hint}</p>}
    </label>
  );
}

/**
 * Kolom password dengan tombol lihat/sembunyikan.
 *
 * Password yang tidak bisa dilihat sama sekali membuat salah ketik hanya
 * ketahuan setelah ditolak — dan pada form pendaftaran, "ditolak" berarti
 * mengetik ulang dua kolom sekaligus. Tombolnya tidak ikut urutan Tab: ia
 * kenyamanan, bukan langkah dalam mengisi form.
 *
 * Bawaannya tersembunyi, dan tidak ada yang mengingat pilihan ini antar kolom
 * maupun antar halaman — membuka satu kolom tidak berarti membuka semuanya.
 */
export function PasswordInput({
  value,
  onChange,
  autoComplete,
  autoFocus,
  required = true,
  invalid = false,
}: {
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  autoFocus?: boolean;
  required?: boolean;
  /** true = isinya sedang salah; tepinya memerah supaya letaknya jelas. */
  invalid?: boolean;
}) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);

  return (
    <div className="relative">
      <input
        type={shown ? "text" : "password"}
        required={required}
        autoFocus={autoFocus}
        className={`${authInputCls} pr-11 ${invalid ? "border-jne-red focus:border-jne-red" : ""}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
      />
      <button
        type="button"
        tabIndex={-1}
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? t("Sembunyikan password") : t("Lihat password")}
        title={shown ? t("Sembunyikan password") : t("Lihat password")}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-zinc-400 transition hover:text-jne-navy"
      >
        {shown ? (
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8" />
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M6.5 6.7C4.6 8 3.2 9.9 2.5 12c1.5 4 5.3 6.5 9.5 6.5 1.7 0 3.3-.4 4.7-1.1M9.9 5.7A10 10 0 0112 5.5c4.2 0 8 2.5 9.5 6.5-.5 1.4-1.4 2.7-2.5 3.8"
            />
          </svg>
        ) : (
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M2.5 12C4 8 7.8 5.5 12 5.5S20 8 21.5 12C20 16 16.2 18.5 12 18.5S4 16 2.5 12z" />
            <circle cx="12" cy="12" r="2.6" />
          </svg>
        )}
      </button>
    </div>
  );
}

export function SubmitButton({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: string }) {
  const { t } = useI18n();
  return (
    <button
      type="submit"
      disabled={busy || disabled}
      className="mt-2 rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow disabled:opacity-50"
    >
      {busy ? t("Memproses…") : children}
    </button>
  );
}

/** Tombol "Masuk dengan Google", hanya dirender bila Google aktif di server. */
export function GoogleButton({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  if (!enabled) return null;
  return (
    <>
      <div className="my-5 flex items-center gap-3">
        <span className="h-px flex-1 bg-jne-border" />
        <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">{t("atau")}</span>
        <span className="h-px flex-1 bg-jne-border" />
      </div>
      <a
        href={apiUrl("/api/auth/google/start")}
        className="flex w-full items-center justify-center gap-3 rounded-lg border border-jne-border bg-white px-5 py-3 text-sm font-semibold text-zinc-700 shadow-sm transition-all duration-200 hover:bg-jne-bg hover:shadow"
      >
        <svg className="h-5 w-5" viewBox="0 0 48 48" aria-hidden>
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
        {t("Masuk dengan Google")}
      </a>
    </>
  );
}
