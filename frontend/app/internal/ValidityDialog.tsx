"use client";

// Popup penetapan masa berlaku supplier.
//
// Procurement menekan sel Aging pada baris registrasi, popup ini terbuka, ia
// memilih durasinya, selesai. Sebelumnya kendali itu hanya ada di halaman
// detail registrasi — artinya menetapkan masa berlaku untuk sepuluh vendor
// menuntut sepuluh kali buka-tutup halaman, padahal keputusannya sendiri satu
// klik.
//
// Isi dan aturannya sama persis dengan ValidityCard di halaman detail; yang
// berbeda hanya tempat ia muncul. Keduanya memanggil endpoint yang sama, dan
// penjaganya tetap di backend (vendor.CanSetValidity).

import { useEffect, useState } from "react";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import { addMonths, agingOf, formatDateID } from "@/lib/aging";
import { useI18n } from "@/lib/i18n";

/** Tombol cepat. Nilainya bulan, bukan tahun, supaya 18 bulan bisa ditambahkan. */
const PRESETS = [
  { label: "1 tahun", months: 12 },
  { label: "2 tahun", months: 24 },
  { label: "3 tahun", months: 36 },
];

export default function ValidityDialog({
  vendorId,
  vendorName,
  validUntil,
  onClose,
  onSaved,
  onSessionExpired,
}: {
  vendorId: number;
  vendorName: string;
  validUntil: string | null;
  onClose: () => void;
  onSaved: () => void;
  onSessionExpired: () => void;
}) {
  const { t, tf } = useI18n();
  const [draft, setDraft] = useState(validUntil ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Acuan tanggal diambil sekali saat popup dibuka, bukan tiap render:
  // aturan react-hooks/purity melarang membaca jam saat merender.
  const [now] = useState(() => new Date(new Date().toDateString()));
  const aging = agingOf({ status: "approved", valid_until: validUntil }, now);

  // Esc menutup popup. Tanpa ini, satu-satunya jalan keluar adalah menemukan
  // tombolnya — dan popup yang hanya bisa ditutup dengan presisi terasa seperti
  // jebakan pada layar sempit.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const simpan = async (nilai: string) => {
    setSaving(true);
    setError("");
    try {
      await adminJson(`/api/vendors/${vendorId}/validity`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ valid_until: nilai }),
      });
      onSaved();
      onClose();
    } catch (e) {
      if (isSessionExpired(e)) return onSessionExpired();
      setError(e instanceof Error ? e.message : t("Gagal menyimpan"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      {/* Latar gelap yang bisa diklik untuk menutup. */}
      <div className="absolute inset-0 bg-jne-navy/40" onClick={onClose} aria-hidden />

      <div
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-md animate-fade-in rounded-2xl border border-jne-border bg-white p-5 shadow-xl"
      >
        <h3 className="text-sm font-bold text-jne-navy">{t("Masa Berlaku Supplier")}</h3>
        <p className="mt-0.5 truncate text-xs text-zinc-500" title={vendorName}>
          {vendorName}
        </p>

        <p className="mt-3 text-xs text-zinc-500">
          {validUntil
            ? tf("Berlaku sampai {tanggal}", { tanggal: formatDateID(validUntil) })
            : t("Belum ditetapkan.")}{" "}
          {aging.kind === "expired" && (
            <span className="font-semibold text-jne-red">
              {tf("Kedaluwarsa {n} hari", { n: -aging.days })}
            </span>
          )}
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.months}
              type="button"
              disabled={saving}
              onClick={() => void simpan(addMonths(now, p.months))}
              title={tf("Berlaku sampai {tanggal}", { tanggal: formatDateID(addMonths(now, p.months)) })}
              className="rounded-lg border border-jne-border bg-white px-3 py-2 text-xs font-bold text-jne-navy transition-all hover:bg-jne-bg disabled:opacity-50"
            >
              {t(p.label)}
            </button>
          ))}
        </div>

        <label className="mt-4 block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
            {t("Atau pilih tanggal berakhir")}
          </span>
          <input
            type="date"
            value={draft}
            min={addMonths(now, 0)}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 shadow-sm focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
          />
        </label>

        {error && <p className="mt-2 text-xs font-semibold text-jne-red">{error}</p>}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {validUntil && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void simpan("")}
              className="mr-auto rounded-lg px-3 py-2 text-xs font-semibold text-zinc-500 transition-all hover:bg-jne-bg hover:text-jne-navy disabled:opacity-40"
            >
              {t("Hapus")}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-jne-border px-4 py-2 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg"
          >
            {t("Batal")}
          </button>
          <button
            type="button"
            disabled={saving || draft === (validUntil ?? "")}
            onClick={() => void simpan(draft)}
            className="rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-40"
          >
            {saving ? t("Menyimpan…") : t("Simpan")}
          </button>
        </div>
      </div>
    </div>
  );
}
