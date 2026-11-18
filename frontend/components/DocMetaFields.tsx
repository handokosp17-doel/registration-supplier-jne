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
import { docNumberRequired, issuedDateRequired, validFromRequired } from "@/lib/documentTypes";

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
 * Tanggal yang wajib untuk dokumen ini. SKB selalu wajib keduanya; NIB, Surat
 * PKS, dan Surat Penawaran Harga wajib Tanggal Terbit saja.
 */
export function metaRules(docType: string, fromRequired?: boolean, toRequired?: boolean) {
  const skb = Boolean(fromRequired) || validFromRequired(docType);
  const terbit = issuedDateRequired(docType);
  return { dari: skb || terbit, terbit, sampai: skb || Boolean(toRequired) };
}

/** Pesan kekurangan isian, atau "" bila lengkap. */
export function docMetaError(
  m: DocMeta,
  docType: string,
  t: (s: string) => string,
  fromRequired?: boolean,
  toRequired?: boolean,
): string {
  const wajib = metaRules(docType, fromRequired, toRequired);
  if (docNumberRequired(docType) && !m.doc_number.trim()) return `${docType}: ${t("Nomor dokumen wajib diisi.")}`;
  if (wajib.terbit && !m.valid_from) return `${docType}: ${t("Tanggal Terbit wajib diisi untuk dokumen ini.")}`;
  if (wajib.dari && !m.valid_from) return `${docType}: ${t("Berlaku Dari wajib diisi untuk dokumen ini.")}`;
  if (wajib.sampai && !m.valid_to) return `${docType}: ${t("Berlaku Sampai wajib diisi untuk dokumen ini.")}`;
  if (m.valid_from && m.valid_to && m.valid_to < m.valid_from)
    return `${docType}: ${t("Berlaku Sampai tidak boleh sebelum Berlaku Dari.")}`;
  return "";
}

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
  const wajib = metaRules(docType, fromRequired, toRequired);
  const set = (k: keyof DocMeta, v: string) => onChange({ ...value, [k]: v });
  const input =
    "mt-1 w-full rounded-lg border border-jne-border bg-white px-2.5 py-1.5 text-xs text-jne-navy focus:border-jne-navy focus:outline-none";

  return (
    <div className="mt-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-[11px] font-semibold text-zinc-600">
          {t("Nomor dokumen")}
          {docNumberRequired(docType) && <span className="text-jne-red"> *</span>}
          <input value={value.doc_number} onChange={(e) => set("doc_number", e.target.value)} className={input} />
        </label>
        <label className="text-[11px] font-semibold text-zinc-600">
          {t("Berlaku Dari / Terbit")}
          {wajib.dari && <span className="text-jne-red"> *</span>}
          <input
            type="date"
            value={value.valid_from}
            onChange={(e) => set("valid_from", e.target.value)}
            className={input}
          />
        </label>
        <label className="text-[11px] font-semibold text-zinc-600">
          {t("Berlaku Sampai")}
          {wajib.sampai && <span className="text-jne-red"> *</span>}
          <input
            type="date"
            value={value.valid_to}
            onChange={(e) => set("valid_to", e.target.value)}
            className={input}
          />
        </label>
      </div>
      <p className="mt-1 text-[10px] text-zinc-400">
        {t("Kosongkan tanggal bila dokumennya tidak punya masa berlaku.")}
      </p>
    </div>
  );
}
