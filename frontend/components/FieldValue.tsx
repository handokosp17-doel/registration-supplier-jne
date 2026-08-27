"use client";

// Tampilan nilai satu field, dipakai bersama oleh halaman verifikasi staf dan
// halaman detail supplier.
//
// Field sederhana (nama, alamat) hanya punya satu nilai. Field majemuk (contact
// person, objek pajak, dokumen) datang dengan rincian label–nilai supaya bisa
// dibaca baris per baris, bukan sebagai satu kalimat panjang dipisah titik.

import { FieldRef } from "../lib/types";
import { serverLabel, useI18n } from "@/lib/i18n";

export function FieldValue({ field }: { field: FieldRef }) {
  const i18n = useI18n();
  const { t } = i18n;
  const details = field.details ?? [];

  if (details.length === 0) {
    return <p className="mt-0.5 break-words text-sm text-jne-navy">{field.value ? t(field.value) : "-"}</p>;
  }

  return (
    <dl className="mt-1 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-[minmax(0,10rem)_1fr]">
      {details.map((d) => (
        <div key={d.label} className="contents">
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400 sm:pt-0.5">
            {serverLabel(d.label, i18n)}
          </dt>
          <dd className="mb-1 break-words text-sm text-jne-navy sm:mb-0">{t(d.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Peringatan otomatis dari server, mis. dokumen yang masa berlakunya habis. */
export function FieldWarning({ field }: { field: FieldRef }) {
  if (!field.warning) return null;

  const danger = field.warning_level === "danger";
  return (
    <p
      className={`mt-2 flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
        danger ? "border-red-200 bg-red-50 text-jne-red" : "border-amber-200 bg-amber-50 text-amber-800"
      }`}
    >
      <span aria-hidden>{danger ? "⚠" : "⏳"}</span>
      <span>{field.warning}</span>
    </p>
  );
}
