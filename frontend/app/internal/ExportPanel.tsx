"use client";

// Export Excel — tombol ringkas di baris aksi tabel, panelnya muncul saat ditekan.
//
// Dulu ini kartu selebar halaman yang selalu terbuka di atas tabel. Padahal
// export dipakai sesekali (akhir bulan), sementara tabelnya dibaca setiap hari:
// ruang vertikalnya lebih berharga untuk daftar registrasi.
//
// Yang diekspor hanya registrasi berstatus "Disetujui" — data yang masih
// diverifikasi atau perlu diperbaiki belum final, jadi tidak boleh ikut ke
// berkas yang dipakai untuk staging ke ERP.
//
// Rentang tanggal mengacu pada dasar yang DIPILIH: tanggal pengajuan pertama
// (bawaan) atau tanggal disetujui. Dulu dasarnya selalu tanggal disetujui dan
// tidak disebut di mana pun — yang menarik "1–3 November" lalu menemukan
// tanggal pengajuan 10 Oktober di berkasnya wajar mengira saringannya rusak.

import { useCallback, useEffect, useState } from "react";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import { apiUrl } from "@/lib/apiBase";
import { useI18n } from "@/lib/i18n";

interface Preview {
  count: number;
  range: string;
}

type Basis = "submitted" | "approved";

/** Dasar tanggal beserta penjelasannya — kalimatnya tampil di panel. */
const BASES: { value: Basis; label: string; from: string; hint: string }[] = [
  {
    value: "submitted",
    label: "Tanggal pengajuan",
    from: "Diajukan dari",
    hint: "Tanggal supplier pertama kali menekan Kirim. Tidak berubah meskipun registrasinya dikirim ulang setelah perbaikan.",
  },
  {
    value: "approved",
    label: "Tanggal disetujui",
    from: "Disetujui dari",
    hint: "Tanggal tim terakhir selesai memverifikasi, sehingga registrasinya berstatus Disetujui.",
  },
];

/** Pintasan rentang yang paling sering dipakai. */
const PRESETS: { label: string; range: () => [string, string] }[] = [
  {
    label: "Bulan ini",
    range: () => {
      const now = new Date();
      return [iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso(now)];
    },
  },
  {
    label: "Bulan lalu",
    range: () => {
      const now = new Date();
      return [
        iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
        iso(new Date(now.getFullYear(), now.getMonth(), 0)),
      ];
    },
  },
  {
    label: "Tahun ini",
    range: () => {
      const now = new Date();
      return [iso(new Date(now.getFullYear(), 0, 1)), iso(now)];
    },
  },
  { label: "Semua", range: () => ["", ""] },
];

/** Format tanggal lokal jadi YYYY-MM-DD tanpa geser zona waktu. */
function iso(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4" aria-hidden>
      <path d="M10 3v9" strokeLinecap="round" />
      <path d="M6.5 9L10 12.5 13.5 9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 14.5V16a1 1 0 001 1h10a1 1 0 001-1v-1.5" strokeLinecap="round" />
    </svg>
  );
}

export default function ExportPanel({ onSessionExpired }: { onSessionExpired: () => void }) {
  const { t, tf } = useI18n();
  const [open, setOpen] = useState(false);
  const [by, setBy] = useState<Basis>("submitted");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  const basis = BASES.find((b) => b.value === by) ?? BASES[0];
  const query = new URLSearchParams();
  query.set("by", by);
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  const queryString = query.toString();

  const refreshPreview = useCallback(() => {
    setChecking(true);
    adminJson<Preview>(`/api/export/preview${queryString ? `?${queryString}` : ""}`)
      .then((d) => {
        setPreview(d);
        setError("");
      })
      .catch((e: Error) => {
        if (isSessionExpired(e)) return onSessionExpired();
        setPreview(null);
        setError(e.message);
      })
      .finally(() => setChecking(false));
  }, [queryString, onSessionExpired]);

  // Hitung ulang setiap rentang berubah, tapi hanya saat panelnya terbuka.
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refreshPreview();
  }, [open, refreshPreview]);

  const nothingToExport = preview !== null && preview.count === 0;
  // Unduhan adalah navigasi biasa; sesinya ikut lewat cookie HttpOnly, jadi
  // URL-nya tidak lagi membawa token.
  const downloadHref = apiUrl(`/api/export${queryString ? `?${queryString}` : ""}`);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title={t("Export registrasi yang sudah disetujui ke Excel")}
        aria-expanded={open}
        className={`flex items-center gap-1.5 rounded-lg border px-3 py-2.5 text-sm font-semibold shadow-sm transition-all duration-200 ${
          open
            ? "border-jne-navy bg-jne-navy text-white"
            : "border-jne-border bg-white text-jne-navy hover:bg-jne-bg"
        }`}
      >
        <DownloadIcon />
        <span className="hidden sm:inline">{t("Export")}</span>
      </button>

      {open && (
        <>
          {/* Klik di luar panel menutupnya. */}
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />

          {/* Lebarnya dibatasi lebar layar dikurangi padding halaman: di ponsel
              320px, panel 20rem yang ditambatkan ke kanan akan menjorok keluar
              dan bagian kirinya terpotong. */}
          <div className="absolute right-0 top-full z-40 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-jne-border bg-white p-4 shadow-lg sm:w-[22rem]">
            <p className="text-sm font-bold text-jne-navy">{t("Export Excel")}</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
              {t("Hanya registrasi yang sudah disetujui. Keempat tanggalnya ikut tertulis di berkas.")}
            </p>

            <p className="mt-3 text-[11px] font-semibold text-zinc-500">{t("Saring berdasarkan")}</p>
            <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-jne-bg p-1" role="radiogroup">
              {BASES.map((b) => (
                <button
                  key={b.value}
                  role="radio"
                  aria-checked={by === b.value}
                  onClick={() => setBy(b.value)}
                  className={`rounded-md px-2 py-1.5 text-[11px] font-semibold transition-all ${
                    by === b.value ? "bg-white text-jne-navy shadow-sm" : "text-zinc-500 hover:text-jne-navy"
                  }`}
                >
                  {t(b.label)}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">{t(basis.hint)}</p>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  onClick={() => {
                    // Bukan [f, t]: t di sini adalah penerjemah.
                    const [start, end] = p.range();
                    setFrom(start);
                    setTo(end);
                  }}
                  className="rounded-full border border-jne-border px-2.5 py-1 text-[11px] font-semibold text-zinc-500 transition-all hover:bg-jne-bg hover:text-jne-navy"
                >
                  {t(p.label)}
                </button>
              ))}
            </div>

            {/* Dua kolom baru setelah 400px: input tanggal bawaan peramban
                punya lebar minimum sendiri, dan di bawah itu isinya terpotong. */}
            <div className="mt-3 grid grid-cols-1 gap-2 xs:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-zinc-500">{t(basis.from)}</span>
                <input type="date" className={dateCls} value={from} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-zinc-500">{t("Sampai")}</span>
                <input type="date" className={dateCls} value={to} onChange={(e) => setTo(e.target.value)} />
              </label>
            </div>

            <div className="mt-3 min-h-[2rem] text-[11px] leading-relaxed">
              {error ? (
                <p className="font-medium text-jne-red">{error}</p>
              ) : checking ? (
                <p className="text-zinc-400">{t("Menghitung…")}</p>
              ) : preview ? (
                nothingToExport ? (
                  <p className="font-medium text-warning-700">
                    {tf("Tidak ada registrasi disetujui pada rentang ini ({range}).", {
                      range: preview.range,
                    })}
                  </p>
                ) : (
                  <p className="text-zinc-600">
                    {tf("{n} registrasi disetujui akan diekspor ({range}).", {
                      n: preview.count,
                      range: preview.range,
                    })}
                  </p>
                )
              ) : null}
            </div>

            <a
              href={downloadHref}
              aria-disabled={nothingToExport}
              onClick={(e) => {
                if (nothingToExport) return e.preventDefault();
                setOpen(false);
              }}
              className={`mt-1 flex items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-bold shadow-sm transition-all duration-200 ${
                nothingToExport
                  ? "pointer-events-none bg-zinc-200 text-zinc-400"
                  : "bg-jne-red text-white hover:bg-jne-red-dark hover:shadow"
              }`}
            >
              <DownloadIcon />
              {t("Unduh Excel")}
            </a>
          </div>
        </>
      )}
    </div>
  );
}

const dateCls =
  "w-full rounded-lg border border-jne-border bg-white px-2.5 py-1.5 text-xs text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";
