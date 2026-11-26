"use client";

// Nomor kontak yang tampil tersamar sampai tombol lihat ditekan (UAT
// 2026-11-25: "masking - view - show nomor").
//
// Yang disamarkan hanya TAMPILANNYA: nilainya tetap dikirim utuh oleh server,
// karena staf yang berhak membuka halaman ini juga berhak menelepon nomor itu.
// Tujuannya mencegah nomor terbaca sekilas dari layar orang lain — bukan
// menyembunyikannya dari pemilik layar.

import { useState } from "react";
import { useI18n } from "@/lib/i18n";

/**
 * maskNumber: 4 digit pertama dan 3 digit terakhir tetap terlihat,
 * sisanya titik — 081234567890 → 0812•••••890. Nomor pendek (≤ 7 digit)
 * hanya menyisakan 2 digit terakhir.
 */
export function maskNumber(raw: string): string {
  const v = raw.trim();
  if (v.length <= 7) return v.length <= 2 ? v : "•".repeat(v.length - 2) + v.slice(-2);
  return v.slice(0, 4) + "•".repeat(v.length - 7) + v.slice(-3);
}

/**
 * isPhoneField: baris perubahan yang berisi nomor kontak — dikenali dari key
 * (contact.<id>.phone / phone2) atau labelnya. Label lama "Nomor Handphone"
 * ikut dikenali: riwayat yang tercatat sebelum 2026-11-25 menyimpan label itu.
 */
export function isPhoneField(key?: string, label?: string): boolean {
  if (key && /^contact\.\d+\.phone2?$/.test(key)) return true;
  return !!label && /Nomor (Kontak|Handphone) [12]\b/i.test(label);
}

export default function MaskedNumber({ value, className }: { value: string; className?: string }) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  if (!value) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 ${className ?? ""}`}>
      <span className="font-mono tabular-nums">{shown ? value : maskNumber(value)}</span>
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        className="rounded p-0.5 text-zinc-400 hover:bg-jne-bg hover:text-jne-navy"
        aria-label={shown ? t("Sembunyikan nomor") : t("Tampilkan nomor")}
        title={shown ? t("Sembunyikan nomor") : t("Tampilkan nomor")}
      >
        {shown ? (
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
            <path d="M3.28 2.22a.75.75 0 00-1.06 1.06l14.5 14.5a.75.75 0 101.06-1.06l-1.745-1.745a10.03 10.03 0 003.3-4.38 1.65 1.65 0 000-1.185A10.004 10.004 0 009.999 3a9.956 9.956 0 00-4.744 1.194L3.28 2.22zM7.752 6.69l1.092 1.092a2.5 2.5 0 013.374 3.373l1.091 1.092a4 4 0 00-5.557-5.557z" />
            <path d="M10.748 13.93l2.523 2.523a9.987 9.987 0 01-3.27.547c-4.258 0-7.894-2.66-9.337-6.41a1.651 1.651 0 010-1.186A10.007 10.007 0 012.839 6.02L6.07 9.252a4 4 0 004.678 4.678z" />
          </svg>
        ) : (
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
            <path d="M10 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" />
            <path
              fillRule="evenodd"
              d="M.664 10.59a1.651 1.651 0 010-1.186A10.004 10.004 0 0110 3c4.257 0 7.893 2.66 9.336 6.41.147.381.146.804 0 1.186A10.004 10.004 0 0110 17c-4.257 0-7.893-2.66-9.336-6.41zM14 10a4 4 0 11-8 0 4 4 0 018 0z"
              clipRule="evenodd"
            />
          </svg>
        )}
      </button>
    </span>
  );
}
