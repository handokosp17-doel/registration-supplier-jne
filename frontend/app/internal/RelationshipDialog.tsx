"use client";

// Popup penetapan hubungan bisnis vendor — Prospective atau Spend Authorized.
//
// Bentuknya sengaja sama persis dengan ValidityDialog: kedua keputusan ini
// diambil orang yang sama, pada baris yang sama, dan sering berurutan. Dua
// bentuk kendali yang berbeda untuk dua keputusan yang berdampingan hanya
// menambah hal yang harus dipelajari.
//
// Dipakai dua tempat — sel pada dashboard, dan kartu di halaman detail — supaya
// menetapkannya untuk sepuluh vendor tidak menuntut sepuluh kali buka-tutup
// halaman. Penjaganya tetap di backend (vendor.SetRelationship).

import { useEffect, useState } from "react";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import { useI18n } from "@/lib/i18n";

/** Nilai yang dikenal backend. Ditulis persis seperti yang diharapkan ERP. */
export const PROSPECTIVE = "Prospective";
export const SPEND_AUTHORIZED = "Spend Authorized";

export const RELATIONSHIP_CHOICES: { value: string; note: string }[] = [
  { value: PROSPECTIVE, note: "Terdaftar, belum boleh ditransaksikan" },
  { value: SPEND_AUTHORIZED, note: "Boleh menerima PO dan pembayaran" },
];

export default function RelationshipDialog({
  vendorId,
  vendorName,
  value,
  onClose,
  onSaved,
  onSessionExpired,
}: {
  vendorId: number;
  vendorName: string;
  value: string;
  onClose: () => void;
  onSaved: () => void;
  onSessionExpired: () => void;
}) {
  const { t } = useI18n();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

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
      await adminJson(`/api/vendors/${vendorId}/relationship`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ business_relationship: nilai }),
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
      <div className="absolute inset-0 bg-jne-navy/40" onClick={onClose} aria-hidden />

      <div
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-md animate-fade-in rounded-2xl border border-jne-border bg-white p-5 shadow-xl"
      >
        <h3 className="text-sm font-bold text-jne-navy">{t("Hubungan Bisnis")}</h3>
        <p className="mt-0.5 truncate text-xs text-zinc-500" title={vendorName}>
          {vendorName}
        </p>

        <p className="mt-3 text-xs text-zinc-500">
          {t("Menentukan apakah vendor ini sudah boleh ditransaksikan. Ikut terkirim ke ERP pada export.")}
        </p>

        <div className="mt-4 flex flex-col gap-2">
          {RELATIONSHIP_CHOICES.map((p) => {
            const aktif = value === p.value;
            return (
              <button
                key={p.value}
                type="button"
                disabled={saving}
                // Menekan pilihan yang sedang menyala mencabutnya kembali.
                // Tanpa itu, penetapan yang salah tidak punya jalan pulang.
                onClick={() => void simpan(aktif ? "" : p.value)}
                className={`rounded-xl border px-3.5 py-2.5 text-left transition-all disabled:opacity-50 ${
                  aktif ? "border-jne-navy bg-jne-navy shadow-sm" : "border-jne-border bg-white hover:bg-jne-bg"
                }`}
              >
                <span className={`block text-xs font-bold ${aktif ? "text-white" : "text-jne-navy"}`}>
                  {t(p.value)}
                </span>
                <span className={`block text-[11px] ${aktif ? "text-white/70" : "text-zinc-500"}`}>{t(p.note)}</span>
              </button>
            );
          })}
        </div>

        {value && <p className="mt-2 text-[11px] text-zinc-400">{t("Tekan pilihan yang menyala untuk mencabutnya.")}</p>}
        {error && <p className="mt-2 text-xs font-semibold text-jne-red">{error}</p>}

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-jne-border px-4 py-2 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg"
          >
            {t("Tutup")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Lencana status, dipakai dashboard maupun halaman detail. */
export function RelationshipBadge({ value }: { value: string }) {
  if (value === SPEND_AUTHORIZED) {
    return (
      <span className="rounded-full bg-success-50 px-2.5 py-1 text-[11px] font-bold text-success-700">
        {SPEND_AUTHORIZED}
      </span>
    );
  }
  if (value === PROSPECTIVE) {
    return <span className="rounded-full bg-info-50 px-2.5 py-1 text-[11px] font-bold text-info-700">{PROSPECTIVE}</span>;
  }
  return <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-bold text-zinc-500">Belum ditetapkan</span>;
}
