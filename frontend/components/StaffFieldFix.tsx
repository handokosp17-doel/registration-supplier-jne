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
// Dokumen tidak punya kolom untuk diketik; yang diedit berkasnya beserta
// nomor dan masa berlakunya (lihat StaffDocumentFix), dengan aturan cek ulang
// yang sama.
//
// Beberapa edit WAJIB disertai berkas terbarunya — nama/nomor NPWP dengan
// kartu NPWP, nomor rekening dengan buku rekening.
// Daftarnya ditanyakan ke server begitu isinya berubah (aturan yang sama
// dengan permintaan ubah data supplier), dan kotak unggahnya muncul di sini,
// tepat di bawah isian yang memicunya. Kolom dan berkas dikirim bersama,
// lengkap dengan nomor dan masa berlaku berkasnya (DocMetaFields).

import { useEffect, useRef, useState } from "react";
import FilePicker from "@/components/FilePicker";
import DocMetaFields, { DocMeta, docMetaError, docMetaForSend, docMetaOf } from "@/components/DocMetaFields";
import { useI18n } from "@/lib/i18n";
import { AddressEditor, FieldEditor, useFieldRules, validateValue } from "@/components/FieldEditor";
import { ProvisionEditor, TaxObjectEditor, useTaxReference } from "@/components/TaxObjectEditor";
import { ADDRESS_REGION_COLUMNS, addressRegionRole, fixKeysOf, isOverrideColumn, staffColumnsOf } from "@/lib/fieldColumns";
import { kodeBoqApplies } from "@/lib/taxObjects";
import { currentValue, ADDRESS_KEYS } from "../app/supplier/registrations/[id]/fieldKeys";
import { FieldRef, Vendor } from "@/lib/types";
import { adminFetch, adminJson, isSessionExpired } from "@/lib/adminAuth";

/**
 * Berkas yang wajib ikut bila edit ini diterapkan: pengganti dokumen yang sudah
 * ada, atau dokumen yang baru menjadi wajib (new) — mis. SPPKP saat Non-PKP →
 * PKP. key = nama kolom berkasnya di form.
 */
type DocNeed = {
  key: string;
  document_id: number;
  new: boolean;
  label: string;
  file_name: string;
  because: string[];
  doc_type: string;
  /** Isian tersimpan (dokumen lama) — diisikan lebih dulu. */
  doc_number: string;
  valid_from: string;
  valid_to: string;
  valid_from_required: boolean;
  valid_to_required: boolean;
};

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
  const [needs, setNeeds] = useState<DocNeed[]>([]);
  const [docFiles, setDocFiles] = useState<Record<string, File>>({});
  const [docMetas, setDocMetas] = useState<Record<string, DocMeta>>({});
  const { t } = useI18n();

  const { ruleFor } = useFieldRules(vendor.country);
  const { refs: taxRefs, provisions: taxProvisions } = useTaxReference();

  const columns = staffColumnsOf(field.key);
  const keys = fixKeysOf(field.key);
  const valueOf = (fk: string) => draft[fk] ?? currentValue(vendor, fk);
  const write = (fk: string, val: string) => setDraft((d) => ({ ...d, [fk]: val }));

  const mappingRow = field.key.startsWith("mapping.")
    ? vendor.mappings?.find((m) => String(m.id) === field.key.split(".")[1])
    : undefined;

  // Objek pajak yang sedang dipilih (bisa baru diganti di kotak ini). Pembelian
  // barang tidak punya Kode BOQ, jadi kolomnya tidak ditampilkan.
  const kategoriObjek =
    taxRefs.find((r) => String(r.id) === valueOf(`${field.key}.pph_reference_id`))?.object_category ??
    mappingRow?.object_category ??
    "";
  const shownColumns = columns.filter(({ col }) => col !== "kode_boq" || kodeBoqApplies(kategoriObjek));

  // Field alamat diedit lewat satu pemilih bertingkat, sama seperti di
  // formulir — mengetik nama kecamatan bebas menghasilkan wilayah yang tidak
  // ada di daftar mana pun.
  const isAddress = ADDRESS_KEYS.includes(field.key);

  // Berkas yang wajib ikut, ditanyakan ulang setiap isinya berubah. Ditunda
  // sebentar supaya tidak bertanya di setiap ketukan.
  const usulan = JSON.stringify(changedOf(vendor, draft));
  useEffect(() => {
    let alive = true;
    const fields = JSON.parse(usulan) as Record<string, string>;
    if (Object.keys(fields).length === 0) return;
    const timer = setTimeout(() => {
      adminJson<DocNeed[]>(`/api/vendors/${vendor.id}/correction/doc-needs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields }),
      })
        .then((list) => {
          if (alive) setNeeds(Array.isArray(list) ? list : []);
        })
        .catch(() => {
          /* server tetap memeriksa saat disimpan */
        });
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [usulan, vendor.id]);
  // Tanpa isian yang berubah tidak ada yang diwajibkan — jawaban lama dibuang.
  const wajib = usulan === "{}" ? [] : needs;

  if (isDocumentKey(field.key)) {
    return (
      <StaffDocumentFix
        vendorId={vendor.id}
        needsApproval={needsApproval}
        documentId={field.key.split(".")[1]}
        doc={vendor.documents?.find((d) => `document.${d.id}` === field.key)}
        onSaved={onSaved}
        onClose={onClose}
        onSessionExpired={onSessionExpired}
      />
    );
  }
  if (keys.length === 0) return null;

  const tutup = () => {
    setDraft({});
    setDocFiles({});
    setDocMetas({});
    setError("");
    onClose();
  };

  const kurangBerkas = wajib.filter((n) => !docFiles[n.key]);
  const metaOf = (n: DocNeed) => docMetas[n.key] ?? docMetaOf(n);
  const salahIsian = wajib
    .map((n) => docMetaError(metaOf(n), n.doc_type || n.label, t, n.valid_from_required, n.valid_to_required))
    .find(Boolean);

  const simpan = async () => {
    const berubah = changedOf(vendor, draft);
    if (Object.keys(berubah).length === 0) {
      tutup();
      return;
    }
    if (kurangBerkas.length > 0) {
      setError(`Unggah dulu berkas ${kurangBerkas.map((n) => n.label).join(", ")}.`);
      return;
    }
    if (salahIsian) {
      setError(salahIsian);
      return;
    }
    setBusy(true);
    setError("");
    try {
      let init: RequestInit = {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: berubah }),
      };
      if (wajib.length > 0) {
        const form = new FormData();
        form.append("fields", JSON.stringify(berubah));
        wajib.forEach((n) => {
          form.append(n.key, docFiles[n.key]);
          form.append(
            `meta.${n.key}`,
            JSON.stringify(docMetaForSend(metaOf(n), n.doc_type || n.label, n.valid_from_required, n.valid_to_required))
          );
        });
        init = { method: "PUT", body: form };
      }
      const res = await adminFetch(`/api/vendors/${vendor.id}/correction`, init);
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
      <p className="mb-2 text-[11px] font-semibold text-warning-800">
        {needsApproval
          ? "Edit oleh tim internal — diajukan ke Head Department atas nama Anda dan baru berlaku setelah disetujui. Begitu disetujui, editnya langsung final tanpa verifikasi ulang."
          : "Edit oleh superadmin — langsung berlaku dan final, tercatat di riwayat atas nama Anda. Registrasi yang sudah disetujui tetap disetujui."}
      </p>

      {isAddress ? (
        <AddressEditor
          values={Object.fromEntries(ADDRESS_KEYS.map((k) => [k, valueOf(k)]))}
          onChange={write}
          editable={() => true}
        />
      ) : columns.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {shownColumns.map(({ col, label }) => {
            const fk = `${field.key}.${col}`;
            // Alamat tambahan di Indonesia: wilayah dipilih bertingkat.
            const region = addressRegionRole(field.key, col, valueOf(`${field.key}.country`));
            if (region === "follower") return null;
            if (region === "lead") {
              return (
                <div key={col} className="sm:col-span-2">
                  <AddressEditor
                    prefix={field.key}
                    values={Object.fromEntries(
                      ADDRESS_REGION_COLUMNS.map((c) => [`${field.key}.${c}`, valueOf(`${field.key}.${c}`)])
                    )}
                    onChange={write}
                  />
                </div>
              );
            }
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

      {wajib.length > 0 && (
        <RequiredDocs
          needs={wajib}
          files={docFiles}
          metaOf={metaOf}
          onMeta={(key, m) => setDocMetas((s) => ({ ...s, [key]: m }))}
          labelOf={(fk) => labelOfKey(field, columns, fk)}
          onPick={(key, f) =>
            setDocFiles((s) => {
              const next = { ...s };
              if (f) next[key] = f;
              else delete next[key];
              return next;
            })
          }
        />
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
          disabled={busy || kurangBerkas.length > 0}
          title={kurangBerkas.length > 0 ? "Unggah dulu berkas yang diwajibkan" : ""}
          onClick={simpan}
          className="rounded-lg bg-jne-red px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-jne-red-dark disabled:opacity-50"
        >
          {busy ? "Menyimpan…" : needsApproval ? "Ajukan ke Head" : "Simpan"}
        </button>
      </div>
    </div>
  );
}

/**
 * Isian yang benar-benar berbeda dari data sekarang. Kolom tarif/kategori
 * khusus boleh dikosongkan: artinya kembali ikut tabel. Kolom lain yang
 * dikosongkan dianggap tidak diubah.
 */
function changedOf(vendor: Vendor, draft: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(draft).filter(
      ([fk, val]) => (val.trim() !== "" || isOverrideColumn(fk)) && val.trim() !== currentValue(vendor, fk).trim(),
    ),
  );
}

/** Nama kolom untuk key perbaikan, dipakai di kalimat "karena X diubah". */
function labelOfKey(field: FieldRef, columns: { col: string; label: string }[], fk: string): string {
  const col = columns.find((c) => `${field.key}.${c.col}` === fk);
  return col ? `${field.label} · ${col.label}` : field.label;
}

/**
 * Kotak unggah berkas yang diwajibkan edit ini. Duduk di dalam kotak edit,
 * tepat di bawah isian yang memicunya — bukan di baris dokumen jauh di bawah
 * yang harus dicari sendiri.
 */
function RequiredDocs({
  needs,
  files,
  metaOf,
  onMeta,
  labelOf,
  onPick,
}: {
  needs: DocNeed[];
  files: Record<string, File>;
  metaOf: (n: DocNeed) => DocMeta;
  onMeta: (key: string, m: DocMeta) => void;
  labelOf: (fixKey: string) => string;
  onPick: (key: string, file: File | null) => void;
}) {
  return (
    <div className="mt-3 rounded-lg border border-warning-300 bg-warning-50 p-3">
      <p className="text-[11px] font-bold text-warning-900">Wajib sertakan berkas pendukungnya</p>
      <p className="mt-0.5 text-[11px] leading-relaxed text-warning-900">
        Perubahan ini harus dibuktikan dengan berkas di bawah ini. Dokumen yang sudah ada diunggah ulang — juga bila
        berkasnya sama, supaya tim yang mengecek ulang melihat berkas yang memuat data baru. Tanpa berkasnya, edit tidak
        bisa disimpan.
      </p>
      <ul className="mt-2 space-y-2">
        {needs.map((n) => (
          <li key={n.key} className="rounded-md border border-warning-200 bg-white p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-jne-navy">{n.label}</span>
              {n.new && (
                <span className="rounded-full bg-info-100 px-2 py-0.5 text-[10px] font-bold text-info-800">
                  Dokumen baru
                </span>
              )}
              {files[n.key] ? (
                <span className="rounded-full bg-success-100 px-2 py-0.5 text-[10px] font-bold text-success-800">
                  Siap diunggah
                </span>
              ) : (
                <span className="rounded-full bg-danger-100 px-2 py-0.5 text-[10px] font-bold text-jne-red">Wajib</span>
              )}
            </div>
            <p className="mt-0.5 text-[10px] text-zinc-500">
              {n.because.length > 0 && <>Karena {n.because.map(labelOf).join(", ")} diubah. </>}
              {n.new ? "Belum ada di registrasi ini — wajib diunggah." : <>Berkas sekarang: {n.file_name || "-"}</>}
            </p>
            <RequiredDocPicker onPick={(f) => onPick(n.key, f)} />
            <DocMetaFields
              docType={n.doc_type || n.label}
              value={metaOf(n)}
              onChange={(m) => onMeta(n.key, m)}
              fromRequired={n.valid_from_required}
              toRequired={n.valid_to_required}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function RequiredDocPicker({ onPick }: { onPick: (file: File | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <FilePicker
      inputRef={ref}
      accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
      onPick={onPick}
      className="mt-1.5 w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-1.5 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
    />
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
  doc,
  onSaved,
  onClose,
  onSessionExpired,
}: {
  vendorId: number;
  needsApproval: boolean;
  documentId: string;
  /** Dokumen yang diganti — nomor & masa berlakunya diisikan lebih dulu. */
  doc?: {
    doc_type: string;
    doc_number: string;
    valid_from: string | null;
    valid_to: string | null;
    valid_from_required?: boolean;
    valid_to_required?: boolean;
  };
  onSaved: (message: string) => void;
  onClose: () => void;
  onSessionExpired: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<DocMeta>(() => docMetaOf(doc));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { t } = useI18n();
  const docType = doc?.doc_type ?? "";
  const dari = Boolean(doc?.valid_from_required);
  const sampai = Boolean(doc?.valid_to_required);

  const simpan = async () => {
    if (!file) {
      setError("Pilih berkas pengganti dulu.");
      return;
    }
    const salah = docMetaError(meta, docType, t, dari, sampai);
    if (salah) {
      setError(salah);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("document_id", documentId);
      form.append("file", file);
      const kirim = docMetaForSend(meta, docType, dari, sampai);
      form.append("doc_number", kirim.doc_number.trim());
      form.append("valid_from", kirim.valid_from);
      form.append("valid_to", kirim.valid_to);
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
      <p className="mb-2 text-[11px] font-semibold text-warning-800">
        {needsApproval
          ? "Edit oleh tim internal — berkas pengganti diajukan ke Head Department atas nama Anda dan baru dipasang setelah disetujui. Begitu disetujui, editnya langsung final tanpa verifikasi ulang."
          : "Edit oleh superadmin — berkas dokumen ini langsung diganti dan final, tercatat di riwayat atas nama Anda. Registrasi yang sudah disetujui tetap disetujui."}
      </p>
      <FilePicker
        inputRef={fileRef}
        accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
        onPick={setFile}
        className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-1.5 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
      />
      <DocMetaFields docType={docType} value={meta} onChange={setMeta} fromRequired={dari} toRequired={sampai} />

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
