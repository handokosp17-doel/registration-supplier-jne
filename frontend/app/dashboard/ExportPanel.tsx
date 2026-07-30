"use client";

// Panel export Excel.
//
// Yang diekspor hanya registrasi berstatus "Disetujui" — data yang masih
// diverifikasi atau perlu diperbaiki belum final, jadi tidak boleh ikut ke
// berkas yang dipakai untuk staging ke ERP.
//
// Rentang tanggal mengacu pada TANGGAL DISETUJUI, sehingga cocok untuk laporan
// periodik seperti "semua vendor yang disetujui bulan Juli".

import { useCallback, useEffect, useState } from "react";
import { adminJson, getAdminToken, isSessionExpired } from "../../lib/adminAuth";

interface Preview {
  count: number;
  range: string;
}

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

export default function ExportPanel({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  const query = new URLSearchParams();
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
  // Token ikut lewat query karena unduhan adalah navigasi biasa, bukan fetch.
  const downloadHref = `/api/export?${queryString ? `${queryString}&` : ""}token=${encodeURIComponent(
    getAdminToken() ?? ""
  )}`;

  return (
    <div className="mb-5 overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-5 py-3 text-left transition-colors hover:bg-jne-bg/60"
      >
        <div>
          <h2 className="text-sm font-bold text-jne-navy">Export Excel</h2>
          <p className="text-[11px] text-zinc-400">
            Hanya registrasi yang sudah disetujui, difilter per tanggal persetujuan
          </p>
        </div>
        <span className="text-zinc-400">{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="border-t border-jne-border px-5 py-4">
          <div className="mb-3 flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                onClick={() => {
                  const [f, t] = p.range();
                  setFrom(f);
                  setTo(t);
                }}
                className="rounded-full border border-jne-border px-3 py-1 text-xs font-semibold text-zinc-500 transition-all hover:bg-jne-bg hover:text-jne-navy"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">Disetujui dari</span>
              <input type="date" className={dateCls} value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">Sampai</span>
              <input type="date" className={dateCls} value={to} onChange={(e) => setTo(e.target.value)} />
            </label>

            <a
              href={downloadHref}
              aria-disabled={nothingToExport}
              onClick={(e) => nothingToExport && e.preventDefault()}
              className={`ml-auto rounded-lg px-5 py-2.5 text-sm font-bold shadow-sm transition-all duration-200 ${
                nothingToExport
                  ? "pointer-events-none bg-zinc-200 text-zinc-400"
                  : "bg-jne-red text-white hover:bg-jne-red-dark hover:shadow"
              }`}
            >
              ⬇ Unduh Excel
            </a>
          </div>

          <div className="mt-3 text-xs">
            {error ? (
              <p className="font-medium text-jne-red">{error}</p>
            ) : checking ? (
              <p className="text-zinc-400">Menghitung…</p>
            ) : preview ? (
              nothingToExport ? (
                <p className="font-medium text-amber-700">
                  Tidak ada registrasi disetujui pada rentang ini ({preview.range}).
                </p>
              ) : (
                <p className="text-zinc-600">
                  <span className="font-bold text-jne-navy">{preview.count}</span> registrasi disetujui akan
                  diekspor <span className="text-zinc-400">({preview.range})</span>.
                </p>
              )
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

const dateCls =
  "rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";
