"use client";

// Payment Terms — kartu di halaman detail registrasi.
//
// Vendor tidak mengisinya. Setiap vendor mulai dari D014 (14 hari); tim
// Procurement atau Treasury boleh menimpanya untuk vendor tertentu, seperti
// Hubungan Bisnis. Formatnya "D" + tiga digit jumlah hari — nilainya statis,
// syarat bayar, bukan hitung mundur.
//
// Yang diketik staf cukup jumlah harinya; huruf D dan nol di depan dirakit di
// sini supaya tidak ada yang perlu menghafal formatnya. Penjaganya tetap di
// backend (vendor.SetPaymentTerms).

import { useState } from "react";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import { useI18n } from "@/lib/i18n";
import { Permission } from "@/lib/types";

export const DEFAULT_PAYMENT_TERMS = "D014";

/** Jumlah hari (0–999) → "D014". null bila bukan jumlah hari. */
export function paymentTermsOf(hari: string): string | null {
  const s = hari.trim();
  if (!/^\d{1,3}$/.test(s)) return null;
  return "D" + s.padStart(3, "0");
}

function hariDari(v: string): number {
  return Number(v.replace(/^D/, "")) || 0;
}

export default function PaymentTermsCard({
  vendorId,
  value,
  permissions,
  onSaved,
  onSessionExpired,
}: {
  vendorId: number;
  value: string;
  /** Tanggung jawab akun ini; hanya bisa diubah dengan Setup Payment Terms. */
  permissions: Permission[];
  onSaved: () => void;
  onSessionExpired: () => void;
}) {
  const { t, tf } = useI18n();
  const boleh = permissions.includes("setup_payment_terms");
  const sekarang = value || DEFAULT_PAYMENT_TERMS;
  const [edit, setEdit] = useState(false);
  const [hari, setHari] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const pratinjau = paymentTermsOf(hari);

  const mulai = () => {
    setHari(String(hariDari(sekarang)));
    setError("");
    setEdit(true);
  };

  const simpan = async (nilai: string) => {
    setSaving(true);
    setError("");
    try {
      await adminJson(`/api/vendors/${vendorId}/payment-terms`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payment_terms: nilai }),
      });
      setEdit(false);
      onSaved();
    } catch (e) {
      if (isSessionExpired(e)) return onSessionExpired();
      setError(e instanceof Error ? e.message : t("Gagal menyimpan"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mb-5 rounded-2xl border border-jne-border bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-jne-navy">Payment Terms</h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            {t("Tidak diisi vendor. Default D014 (14 hari); Procurement atau Treasury dapat mengubahnya.")}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="rounded-full bg-zinc-100 px-2.5 py-1 font-mono text-[11px] font-bold text-jne-navy">
            {sekarang}
          </span>
          <span className="text-[11px] text-zinc-500">{tf("{n} hari", { n: hariDari(sekarang) })}</span>
          {boleh && !edit && (
            <button
              type="button"
              onClick={mulai}
              className="rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark"
            >
              {t("Ubah")}
            </button>
          )}
        </div>
      </div>

      {edit && (
        <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-jne-border pt-4">
          <label className="text-xs font-semibold text-jne-navy">
            {t("Jumlah hari")}
            <input
              type="text"
              inputMode="numeric"
              maxLength={3}
              value={hari}
              onChange={(e) => setHari(e.target.value.replace(/\D/g, ""))}
              className="mt-1 block w-24 rounded-lg border border-jne-border px-3 py-2 text-sm"
              autoFocus
            />
          </label>
          <span className="pb-2 font-mono text-sm font-bold text-jne-navy">→ {pratinjau ?? "—"}</span>
          <div className="flex gap-2 pb-0.5">
            <button
              type="button"
              disabled={saving || !pratinjau || pratinjau === sekarang}
              onClick={() => pratinjau && void simpan(pratinjau)}
              className="rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-50"
            >
              {t("Simpan")}
            </button>
            {sekarang !== DEFAULT_PAYMENT_TERMS && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void simpan(DEFAULT_PAYMENT_TERMS)}
                className="rounded-lg border border-jne-border px-4 py-2 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg disabled:opacity-50"
              >
                {t("Kembalikan ke D014")}
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => setEdit(false)}
              className="rounded-lg border border-jne-border px-4 py-2 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg disabled:opacity-50"
            >
              {t("Batal")}
            </button>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-xs font-semibold text-jne-red">{error}</p>}
    </section>
  );
}
