"use client";

// Nomor dan masa berlaku yang ikut setiap berkas yang diunggah.
//
// Dipakai semua jalur unggah yang dulu hanya membawa berkas: kotak edit tim
// internal, ganti berkas oleh tim internal, permintaan ubah data supplier, dan
// ganti berkas saat supplier memperbaiki registrasi. Server memeriksa isian
// yang sama (backend/internal/vendor/docmeta.go) — termasuk format nomor per
// jenis dokumen dan tanggal yang diwajibkan objek pajak; pemeriksaan di sini
// hanya supaya kekurangan yang jelas tidak perlu menunggu jawaban server.

import { useI18n } from "@/lib/i18n";
import { docDates, docNumberRequired } from "@/lib/documentTypes";

/** Isian satu berkas. Tanggal YYYY-MM-DD; kosong = tidak punya masa berlaku. */
export interface DocMeta {
  doc_number: string;
  valid_from: string;
  valid_to: string;
}

export const EMPTY_DOC_META: DocMeta = { doc_number: "", valid_from: "", valid_to: "" };

/** Isian tersimpan sebuah dokumen, untuk diisikan lebih dulu. */
export function docMetaOf(doc?: {
  doc_number?: string;
  valid_from?: string | null;
  valid_to?: string | null;
}): DocMeta {
  return {
    doc_number: doc?.doc_number ?? "",
    valid_from: doc?.valid_from ?? "",
    valid_to: doc?.valid_to ?? "",
  };
}

/**
 * Tanggal yang ditanyakan dan yang wajib untuk dokumen ini — satu aturan untuk
 * semua tempat unggah (lihat docDates di lib/documentTypes).
 */
export function metaRules(docType: string, fromRequired?: boolean, toRequired?: boolean) {
  const d = docDates(docType, fromRequired, toRequired);
  return { ...d, dari: d.terbitWajib || d.dariWajib, terbit: d.terbitWajib, sampai: d.sampaiWajib };
}

/**
 * Isian yang dikirim: tanggal yang kolomnya tidak ditampilkan dikosongkan.
 * Tanpa ini nilai lama yang diisikan lebih dulu (docMetaOf) ikut terkirim
 * diam-diam — mis. Berlaku Sampai pada NIB yang kini hanya bertanggal terbit.
 */
export function docMetaForSend(m: DocMeta, docType: string, fromRequired?: boolean, toRequired?: boolean): DocMeta {
  const { mode } = docDates(docType, fromRequired, toRequired);
  if (mode === "none") return { ...m, valid_from: "", valid_to: "" };
  if (mode === "terbit") return { ...m, valid_to: "" };
  return m;
}

/** Pesan kekurangan isian, atau "" bila lengkap. */
export function docMetaError(
  m: DocMeta,
  docType: string,
  t: (s: string) => string,
  fromRequired?: boolean,
  toRequired?: boolean,
): string {
  const d = docDates(docType, fromRequired, toRequired);
  if (docNumberRequired(docType) && !m.doc_number.trim()) return `${docType}: ${t("Nomor dokumen wajib diisi.")}`;
  if (d.terbitWajib && !m.valid_from) return `${docType}: ${t("Tanggal Terbit wajib diisi untuk dokumen ini.")}`;
  if (d.dariWajib && !m.valid_from) return `${docType}: ${t("Berlaku Dari wajib diisi untuk dokumen ini.")}`;
  if (d.sampaiWajib && !m.valid_to) return `${docType}: ${t("Berlaku Sampai wajib diisi untuk dokumen ini.")}`;
  if (d.mode === "masa" && m.valid_from && m.valid_to && m.valid_to < m.valid_from)
    return `${docType}: ${t("Berlaku Sampai tidak boleh sebelum Berlaku Dari.")}`;
  return "";
}

/**
 * Kolom nomor dan tanggal satu berkas. Hanya tanggal yang memang berlaku untuk
 * jenis dokumennya yang ditampilkan:
 *
 *   tanpa tanggal   NPWP, KTP, buku rekening, …
 *   Tanggal Terbit  NIB, Akta, SPPKP, Surat PKS, …
 *   masa berlaku    SKB, SKET, dokumen objek pajak bermasa berlaku, dokumen
 *                   lain-lain
 */
export default function DocMetaFields({
  docType,
  value,
  onChange,
  fromRequired,
  toRequired,
}: {
  docType: string;
  value: DocMeta;
  onChange: (next: DocMeta) => void;
  fromRequired?: boolean;
  toRequired?: boolean;
}) {
  const { t } = useI18n();
  const d = docDates(docType, fromRequired, toRequired);
  const set = (k: keyof DocMeta, v: string) => onChange({ ...value, [k]: v });
  const input =
    "mt-1 w-full rounded-lg border border-jne-border bg-white px-2.5 py-1.5 text-xs text-jne-navy focus:border-jne-navy focus:outline-none";
  const wajib = <span className="text-jne-red"> *</span>;
  const kolom = d.mode === "none" ? "" : d.mode === "terbit" ? "sm:grid-cols-2" : "sm:grid-cols-3";

  return (
    <div className="mt-2">
      <div className={`grid gap-2 ${kolom}`}>
        <label className="text-[11px] font-semibold text-zinc-600">
          {t("Nomor dokumen")}
          {docNumberRequired(docType) && wajib}
          <input value={value.doc_number} onChange={(e) => set("doc_number", e.target.value)} className={input} />
        </label>
        {d.mode === "terbit" && (
          <label className="text-[11px] font-semibold text-zinc-600">
            {t("Tanggal Terbit")}
            {d.terbitWajib && wajib}
            <input
              type="date"
              value={value.valid_from}
              onChange={(e) => set("valid_from", e.target.value)}
              className={input}
            />
          </label>
        )}
        {d.mode === "masa" && (
          <>
            <label className="text-[11px] font-semibold text-zinc-600">
              {t("Berlaku Dari")}
              {d.dariWajib && wajib}
              <input
                type="date"
                value={value.valid_from}
                onChange={(e) => set("valid_from", e.target.value)}
                className={input}
              />
            </label>
            <label className="text-[11px] font-semibold text-zinc-600">
              {t("Berlaku Sampai")}
              {d.sampaiWajib && wajib}
              <input
                type="date"
                value={value.valid_to}
                onChange={(e) => set("valid_to", e.target.value)}
                className={input}
              />
            </label>
          </>
        )}
      </div>
      {d.mode === "masa" && !d.dariWajib && !d.sampaiWajib && (
        <p className="mt-1 text-[10px] text-zinc-400">
          {t("Kosongkan tanggal bila dokumennya tidak punya masa berlaku.")}
        </p>
      )}
    </div>
  );
}
