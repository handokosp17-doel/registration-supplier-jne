"use client";

// Kotak isian password dengan tombol lihat/sembunyikan.
//
// Satu-satunya tempat mata itu digambar. Sebelumnya ia hanya ada di layar
// supplier, sementara staf JNE mengetik passwordnya buta — padahal keduanya
// menghadapi masalah yang persis sama: password yang panjang, papan ketik
// ponsel yang salah huruf, dan tidak ada cara memastikan selain mencoba masuk
// lalu gagal.
//
// Kelas CSS-nya datang dari pemanggil, bukan ditetapkan di sini. Layar masuk
// supplier, layar masuk staf, dan tabel akun superadmin punya bentuk kotak
// isian yang berbeda-beda; yang harus sama cuma perilakunya.
//
// Tombolnya tidak ikut urutan Tab (tabIndex={-1}). Yang mengetik password
// hendak menekan Enter sesudahnya, dan tombol yang menyela di antara keduanya
// membuat setiap login butuh satu tekan Tab tambahan.

import { useState } from "react";
import { useI18n } from "@/lib/i18n";

export default function PasswordField({
  value,
  onChange,
  className,
  autoComplete,
  autoFocus,
  placeholder,
  required = false,
  invalid = false,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Kelas kotak isiannya; ruang untuk tombolnya ditambahkan di sini. */
  className: string;
  autoComplete: string;
  autoFocus?: boolean;
  placeholder?: string;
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
        placeholder={placeholder}
        className={`${className} pr-11 ${invalid ? "border-jne-red focus:border-jne-red" : ""}`}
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
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M2.5 12C4 8 7.8 5.5 12 5.5S20 8 21.5 12C20 16 16.2 18.5 12 18.5S4 16 2.5 12z"
            />
            <circle cx="12" cy="12" r="2.6" />
          </svg>
        )}
      </button>
    </div>
  );
}
