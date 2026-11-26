"use client";

// Riwayat perubahan registrasi.
//
// Dipakai dua sisi sekaligus — portal supplier dan halaman verifikasi staf —
// karena isinya sama: apa yang berubah, dari apa menjadi apa, oleh siapa, kapan.
// Bedanya hanya alamat endpoint dan cara menampilkannya, jadi itu yang dijadikan
// prop.
//
// Nilai lama ditampilkan dicoret di sebelah nilai barunya. Tanpa itu, riwayat
// hanya menjawab "pernah diubah" — padahal yang biasanya ditanyakan saat ada
// masalah justru "diubah dari berapa".
//
// Urutannya dari yang PALING AWAL. Riwayat dibaca untuk menelusuri bagaimana
// sebuah data sampai pada bentuknya sekarang, dan penelusuran seperti itu
// dimulai dari kejadian pertama, bukan dari yang terakhir.

import { useCallback, useEffect, useState } from "react";

import { displayCountry } from "@/lib/countries";
import { ChangeLogEntry } from "@/lib/types";
import { serverLabel, useI18n } from "@/lib/i18n";
import MaskedNumber, { isPhoneField } from "@/components/MaskedNumber";

export default function ChangeHistory({
  url,
  fetcher,
  reloadKey = 0,
  collapsible = false,
  id,
  title,
}: {
  /** Endpoint riwayat: /api/vendor/history, /api/vendors/:id/history, … */
  url: string;
  /** vendorJson untuk supplier, adminJson untuk staf. */
  fetcher: <T>(input: string, init?: RequestInit) => Promise<T>;
  /**
   * Naikkan nilainya setiap kali data induk berubah agar riwayatnya ikut
   * dimuat ulang — tanpa ini, perubahan yang baru disimpan tidak muncul
   * sampai halaman dibuka ulang.
   */
  reloadKey?: number;
  /**
   * true = tampil sebagai satu tombol yang membuka daftarnya ke bawah.
   * false = daftarnya langsung terbuka, dipakai bila bagian ini memang tujuan
   * sebuah tautan navigasi.
   */
  collapsible?: boolean;
  /** Jangkar untuk ditautkan dari navigasi bagian. */
  id?: string;
  title?: string;
}) {
  const i18n = useI18n();
  const { t, tf } = i18n;
  const [entries, setEntries] = useState<ChangeLogEntry[] | null>(null);
  const [open, setOpen] = useState(!collapsible);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    fetcher<ChangeLogEntry[]>(url)
      .then((d) => {
        // Server mengirim terbaru lebih dulu; dibalik supaya terbaca kronologis.
        setEntries([...d].reverse());
        setError("");
      })
      .catch((e: Error) => setError(e.message));
    // reloadKey sengaja masuk daftar dependensi meski tidak dipakai di dalam:
    // perubahannya adalah penanda "data induk sudah berubah, muat ulang".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, fetcher, reloadKey]);

  useEffect(load, [load]);

  // Registrasi yang belum pernah berubah tidak perlu bagian kosong.
  if (!entries || entries.length === 0) return null;

  return (
    <section
      id={id}
      className="mb-4 overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm scroll-mt-24"
    >
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-jne-bg/60"
      >
        <span className="flex items-center gap-2">
          <span className="text-sm font-bold text-jne-navy">{title ?? t("Riwayat Perubahan")}</span>
          <span className="rounded-full bg-jne-bg px-2 py-0.5 text-[11px] font-bold text-zinc-500">
            {entries.length}
          </span>
        </span>
        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
          {open ? t("Tutup") : t("Lihat riwayat")}
          <svg
            className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </span>
      </button>

      {error && <p className="px-5 pb-2 text-xs font-medium text-jne-red">{error}</p>}

      {open && (
        <ol className="divide-y divide-jne-border/50 border-t border-jne-border">
          {entries.map((e) => (
            <li key={e.id} className="flex gap-3 px-5 py-3">
              <span
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                  e.kind === "event" ? "bg-jne-navy/40" : "bg-jne-red/60"
                }`}
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-xs font-bold text-jne-navy">{serverLabel(e.label, i18n)}</span>
                  {e.registration_no && (
                    <span className="font-mono text-[10px] font-semibold text-jne-red">
                      {e.registration_no}
                    </span>
                  )}
                  <span className="text-[11px] text-zinc-400">
                    {e.created_at} · {t(e.actor)}
                    {e.revision > 0 && " · " + tf("revisi {n}", { n: e.revision })}
                  </span>
                </div>

                {e.kind === "field" && (
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="rounded bg-danger-50 px-1.5 py-0.5 text-jne-red line-through decoration-jne-red/40">
                      {!e.old_value ? (
                        t("(kosong)")
                      ) : isPhoneField(e.field_key, e.label) ? (
                        <MaskedNumber value={e.old_value} />
                      ) : (
                        t(displayCountry(e.label, e.old_value))
                      )}
                    </span>
                    <span className="text-zinc-300">→</span>
                    <span className="rounded bg-success-50 px-1.5 py-0.5 font-medium text-success-800">
                      {!e.new_value ? (
                        t("(kosong)")
                      ) : isPhoneField(e.field_key, e.label) ? (
                        <MaskedNumber value={e.new_value} />
                      ) : (
                        t(displayCountry(e.label, e.new_value))
                      )}
                    </span>
                  </p>
                )}

                {e.note && <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">{t(e.note)}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
