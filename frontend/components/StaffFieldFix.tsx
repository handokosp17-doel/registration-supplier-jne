"use client";

// Koreksi satu baris data oleh tim internal.
//
// Dipasang di dalam panel verifikasi, di baris yang sama dengan Setuju/Tolak —
// karena di situlah salah ketik ditemukan. Menolak satu digit rekening yang
// keliru berarti mengirim seluruh registrasi kembali ke supplier dan menunggu
// ia mengetik ulang data yang menurutnya sudah benar; memperbaikinya di tempat
// menyelesaikan hal yang sama dalam satu tindakan.
//
// Tertutup sampai ditekan. Menggambar seluruh panel sebagai kotak isian membuat
// "apa isi data ini" — pertanyaan yang jauh lebih sering ditanyakan di layar
// ini — harus dibaca dari dalam kotak-kotak yang semuanya tampak sedang diedit.
//
// Dari tim verifikator, edit hanya DIAJUKAN: datanya baru berubah setelah
// superadmin menyetujuinya, supaya yang mengedit dan yang menyetujui dua orang
// berbeda. Edit superadmin langsung berlaku. Mana yang berlaku disebutkan di
// kotak isian, sebelum Simpan ditekan.
//
// Koreksi MENGULANG verifikasi untuk field yang disentuh: keputusan ketiga tim
// atasnya dibatalkan dan registrasi yang tadinya disetujui kembali ke antrean.
// Itu disebutkan di layar sebelum tombol Simpan ditekan, bukan sesudahnya —
// "ternyata seluruh tim harus mencentang ulang" bukan kejutan yang pantas
// diberikan kepada orang yang baru saja membetulkan satu digit.
//
// Yang dipakai bersama dengan layar perbaikan supplier: daftar kolom
// (lib/fieldColumns), aturan pengisian (/api/reference/field-rules), dan
// kontrol isiannya. Satu nilai tidak boleh sah di satu layar dan ditolak di
// layar lain.
//
// Dokumen tidak punya kolom untuk diketik; yang diedit berkasnya (lihat
// StaffDocumentFix), dengan aturan cek ulang yang sama.

import { useRef, useState } from "react";
import FilePicker from "@/components/FilePicker";
import { AddressEditor, FieldEditor, useFieldRules, validateValue } from "@/components/FieldEditor";
import { ProvisionEditor, TaxObjectEditor, useTaxReference } from "@/components/TaxObjectEditor";
import { fixKeysOf, isOverrideColumn, staffColumnsOf } from "@/lib/fieldColumns";
import { currentValue, ADDRESS_KEYS } from "../app/supplier/registrations/[id]/fieldKeys";
import { FieldRef, Vendor } from "@/lib/types";
import { adminFetch, isSessionExpired } from "@/lib/adminAuth";

/**
 * Tombol pembuka edit.
 *
 * Terpisah dari kotak isiannya karena keduanya duduk di tempat berbeda pada
 * baris: tombolnya di kolom kanan bersama Setuju/Tolak, kotaknya melebar penuh
 * di bawah baris. Satu komponen yang berisi keduanya akan memaksa kotak isian
 * masuk ke kolom sempit di sebelah kanan.
 */
export function StaffFixButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="shrink-0 rounded-lg border border-jne-navy/25 bg-white px-3 py-1.5 text-[11px] font-bold text-jne-navy transition hover:border-jne-navy hover:bg-jne-bg"
    >
      Edit
    </button>
  );
}

export default function StaffFieldFix({
  vendor,
  field,
  needsApproval,
  onSaved,
  onClose,
  onSessionExpired,
}: {
  vendor: Vendor;
  field: FieldRef;
  /** true = editnya diajukan ke superadmin, belum langsung berlaku. */
  needsApproval: boolean;
  onSaved: (message: string) => void;
  onClose: () => void;
  onSessionExpired: () => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const { ruleFor } = useFieldRules(vendor.country);
  const { refs: taxRefs, provisions: taxProvisions } = useTaxReference();

  const columns = staffColumnsOf(field.key);
  const keys = fixKeysOf(field.key);
  const valueOf = (fk: string) => draft[fk] ?? currentValue(vendor, fk);
  const write = (fk: string, val: string) => setDraft((d) => ({ ...d, [fk]: val }));

  const mappingRow = field.key.startsWith("mapping.")
    ? vendor.mappings?.find((m) => String(m.id) === field.key.split(".")[1])
    : undefined;

  // Field alamat diedit lewat satu pemilih bertingkat, sama seperti di
  // formulir — mengetik nama kecamatan bebas menghasilkan wilayah yang tidak
  // ada di daftar mana pun.
  const isAddress = ADDRESS_KEYS.includes(field.key);

  if (isDocumentKey(field.key)) {
    return (
      <StaffDocumentFix
        vendorId={vendor.id}
        needsApproval={needsApproval}
        documentId={field.key.split(".")[1]}
        onSaved={onSaved}
        onClose={onClose}
        onSessionExpired={onSessionExpired}
      />
    );
  }
  if (keys.length === 0) return null;

  const tutup = () => {
    setDraft({});
    setError("");
    onClose();
  };

  const simpan = async () => {
    const berubah = Object.fromEntries(
      // Kolom tarif/kategori khusus boleh dikosongkan: artinya kembali ikut
      // tabel. Kolom lain yang dikosongkan dianggap tidak diubah.
      Object.entries(draft).filter(
        ([fk, val]) => (val.trim() !== "" || isOverrideColumn(fk)) && val.trim() !== currentValue(vendor, fk).trim(),
      ),
    );
    if (Object.keys(berubah).length === 0) {
      tutup();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await adminFetch(`/api/vendors/${vendor.id}/correction`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: berubah }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || "Gagal menyimpan perubahan");
      tutup();
      onSaved(typeof body?.message === "string" ? body.message : "");
    } catch (e) {
      if (isSessionExpired(e)) {
        onSessionExpired();
        return;
      }
      setError(e instanceof Error ? e.message : "Gagal menyimpan perubahan");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 w-full rounded-lg border border-jne-border bg-jne-bg/40 p-3">
      <p className="mb-2 text-[11px] font-semibold text-amber-800">
        {needsApproval
          ? "Edit oleh tim internal — diajukan ke Head Department atas nama Anda dan baru berlaku setelah disetujui. Setelah berlaku, data yang diubah dicek ulang oleh ketiga tim."
          : "Edit oleh Head Department (superadmin) — langsung berlaku dan tercatat di riwayat atas nama Anda. Data yang diubah harus dicek ulang oleh ketiga tim, dan registrasi yang sudah disetujui kembali menunggu verifikasi."}
      </p>

      {isAddress ? (
        <AddressEditor
          values={Object.fromEntries(ADDRESS_KEYS.map((k) => [k, valueOf(k)]))}
          onChange={write}
          editable={() => true}
        />
      ) : columns.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {columns.map(({ col, label }) => {
            const fk = `${field.key}.${col}`;
            const rule = ruleFor(fk);
            const err = fk in draft ? validateValue(rule, valueOf(fk)) : null;
            return (
              <label key={col} className="block">
                <span className="mb-1 block text-[11px] font-semibold text-zinc-500">{label}</span>
                {rule?.source === "pph" ? (
                  <TaxObjectEditor
                    refs={taxRefs}
                    value={valueOf(fk)}
                    taxCategory={mappingRow?.tax_category ?? ""}
                    onChange={(val) => write(fk, val)}
                  />
                ) : rule?.source === "provision" ? (
                  <ProvisionEditor
                    provisions={taxProvisions}
                    value={valueOf(fk)}
                    recordType={vendor.record_type}
                    onChange={(val) => write(fk, val)}
                  />
                ) : (
                  <FieldEditor rule={rule} value={valueOf(fk)} onChange={(val) => write(fk, val)} />
                )}
                {col === "rate_override" && mappingRow && (
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Tarif tabel: {tarifTabel(mappingRow.rate, mappingRow.rate_note)} — kosongkan untuk ikut tabel.
                  </p>
                )}
                {col === "pph_category_override" && mappingRow && (
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Kategori tabel: {mappingRow.pph_category || "-"} — kosongkan untuk ikut tabel.
                  </p>
                )}
                {err && <p className="mt-1 text-[11px] font-medium text-jne-red">{err}</p>}
              </label>
            );
          })}
        </div>
      ) : (
        <>
          <FieldEditor
            rule={ruleFor(keys[0] ?? "")}
            value={valueOf(keys[0] ?? "")}
            onChange={(val) => write(keys[0] ?? "", val)}
            autoFocus
          />
          {keys[0] && keys[0] in draft && (
            <p className="mt-1 text-[11px] font-medium text-jne-red">
              {validateValue(ruleFor(keys[0]), valueOf(keys[0]))}
            </p>
          )}
        </>
      )}

      {error && <p className="mt-2 text-[11px] font-semibold text-jne-red">{error}</p>}

      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={tutup}
          className="rounded-lg border border-jne-border px-3 py-1.5 text-[11px] font-semibold text-zinc-600 transition hover:bg-white"
        >
          Batal
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={simpan}
          className="rounded-lg bg-jne-red px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-jne-red-dark disabled:opacity-50"
        >
          {busy ? "Menyimpan…" : needsApproval ? "Ajukan ke Head" : "Simpan"}
        </button>
      </div>
    </div>
  );
}

/** Dokumen yang sudah tersimpan: document.<id>. Dokumen baru (document.baru1) belum punya berkas untuk diganti. */
export function isDocumentKey(key: string): boolean {
  return /^document\.\d+$/.test(key);
}

/**
 * Edit dokumen: ganti berkasnya. Nomor dan masa berlaku dokumen tetap; yang
 * diganti hanya berkas, sama seperti penggantian lewat permintaan ubah data.
 */
function StaffDocumentFix({
  vendorId,
  needsApproval,
  documentId,
  onSaved,
  onClose,
  onSessionExpired,
}: {
  vendorId: number;
  needsApproval: boolean;
  documentId: string;
  onSaved: (message: string) => void;
  onClose: () => void;
  onSessionExpired: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const simpan = async () => {
    if (!file) {
      setError("Pilih berkas pengganti dulu.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("document_id", documentId);
      form.append("file", file);
      const res = await adminFetch(`/api/vendors/${vendorId}/correction/document`, { method: "POST", body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || "Gagal mengganti dokumen");
      onSaved(typeof body?.message === "string" ? body.message : "");
    } catch (e) {
      if (isSessionExpired(e)) {
        onSessionExpired();
        return;
      }
      setError(e instanceof Error ? e.message : "Gagal mengganti dokumen");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 w-full rounded-lg border border-jne-border bg-jne-bg/40 p-3">
      <p className="mb-2 text-[11px] font-semibold text-amber-800">
        {needsApproval
          ? "Edit oleh tim internal — berkas pengganti diajukan ke Head Department atas nama Anda dan baru dipasang setelah disetujui. Setelah itu dokumennya dicek ulang oleh ketiga tim."
          : "Edit oleh Head Department (superadmin) — berkas dokumen ini langsung diganti dan tercatat di riwayat atas nama Anda. Dokumennya harus dicek ulang oleh ketiga tim, dan registrasi yang sudah disetujui kembali menunggu verifikasi."}
      </p>
      <FilePicker
        inputRef={fileRef}
        accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
        onPick={setFile}
        className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-1.5 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
      />

      {error && <p className="mt-2 text-[11px] font-semibold text-jne-red">{error}</p>}

      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-jne-border px-3 py-1.5 text-[11px] font-semibold text-zinc-600 transition hover:bg-white"
        >
          Batal
        </button>
        <button
          type="button"
          disabled={busy || !file}
          onClick={simpan}
          className="rounded-lg bg-jne-red px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-jne-red-dark disabled:opacity-50"
        >
          {busy ? "Mengunggah…" : needsApproval ? "Ajukan ke Head" : "Simpan"}
        </button>
      </div>
    </div>
  );
}

/** Tarif tabel dalam persen, untuk petunjuk di bawah kolom tarif khusus. */
function tarifTabel(rate: number | null, note: string): string {
  if (rate === null || rate === undefined) return note || "-";
  return `${String(Math.round(rate * 100 * 10000) / 10000).replace(".", ",")}%`;
}
