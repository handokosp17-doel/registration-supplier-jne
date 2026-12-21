"use client";

// Kerangka kartu untuk seluruh halaman autentikasi supplier: masuk, daftar,
// aktivasi, lupa password, dan reset password.
//
// Tiap langkah punya halaman sendiri (URL-nya jelas dan tombol back berfungsi),
// tetapi tampilannya sama — jadi bagian yang berulang dikumpulkan di sini.

import Image from "next/image";
import PublicNavbar from "@/components/PublicNavbar";
import { useI18n } from "@/lib/i18n";
import { translateAuthMessage } from "@/lib/authMessages";
import PasswordField from "@/components/PasswordField";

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
  // Pesan hijau dan merah sering datang dari server dalam Bahasa Indonesia.
  // Diterjemahkan di sini, sekali, supaya tidak ada halaman yang lupa.
  const tr = useI18n();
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
              <div className="mb-4 rounded-lg border border-success-200 bg-success-50 px-3 py-2.5 text-xs font-medium leading-relaxed text-success-800">
                {translateAuthMessage(notice, tr)}
              </div>
            )}

            {error && (
              <div className="mb-4 rounded-lg border border-danger-200 bg-danger-50 px-3 py-2.5 text-xs font-medium leading-relaxed text-jne-red">
                {translateAuthMessage(error, tr)}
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
/**
 * Kotak password layar autentikasi supplier.
 *
 * Tinggal pembungkus tipis: mata lihat/sembunyikannya digambar di
 * components/PasswordField supaya layar staf memakai yang persis sama. Yang
 * ditambahkan di sini hanya kelas kotak isian milik layar ini, dan `required`
 * yang di sini menyala secara bawaan — setiap password di layar autentikasi
 * memang wajib diisi.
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
  return (
    <PasswordField
      value={value}
      onChange={onChange}
      className={authInputCls}
      autoComplete={autoComplete}
      autoFocus={autoFocus}
      required={required}
      invalid={invalid}
    />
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
