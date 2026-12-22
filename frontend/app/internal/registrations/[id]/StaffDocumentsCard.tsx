"use client";

// Dokumen vendor hasil impor — diunggah tim internal.
//
// Kartu ini HANYA muncul untuk vendor yang masuk lewat impor master data.
// Untuk registrasi biasa, dokumennya diunggah suppliernya sendiri lewat alur
// penolakan atau permintaan ubah data, dan itu bukan formalitas: seluruh alur
// verifikasi berdiri di atas perbedaan antara "yang dinyatakan supplier" dan
// "yang diperiksa JNE". Perbedaan itu hilang begitu keduanya boleh menulis ke
// kolom yang sama.
//
// Vendor impor tidak punya perbedaan itu untuk dijaga — tidak ada akun supplier
// di balik namanya, tidak ada siapa pun yang bisa diminta mengunggah NPWP-nya.
// Dokumennya ada di lemari Procurement, dan tanpa kartu ini ia tidak akan
// pernah sampai ke sistem. Backend menjaga batas yang sama (staffdoc.go), jadi
// menyembunyikan kartunya di sini bukan pengamanan, melainkan cara supaya
// verifikator tidak menemukan pintu yang setiap kali dibuka menjawab "bukan
// untuk registrasi ini".
//
// Daftar dokumennya dihitung server dari isian vendornya (`required`, lihat
// vendor.RequiredDocSlots): NPWP & KTP, NIB / Non PKP / SPPKP sesuai jenisnya,
// dokumen yang disyaratkan objek pajak, serta buku rekening untuk SETIAP
// rekening. Surat pernyataan bank ikut ditawarkan per rekening sebagai slot
// opsional (`optional`): boleh diunggah, tetapi tidak dihitung kurang. Berkas impor tidak lagi membawa sheet
// dokumen — nomor dan masa berlakunya diisi di sini, bersamaan dengan
// berkasnya, karena di sinilah dokumennya sedang dipegang orang.
//
// Dokumen opsional (mis. Akta Pendirian) ditambahkan lewat "Tambah dokumen
// lain" — dulu jalannya lewat sheet dokumen di berkas impor. Pilihannya daftar
// jenis dokumen yang sama dengan formulir (termasuk Surat PKS & Penawaran
// Harga), ditambah jenis yang dibuat superadmin, dikurangi yang sudah ada di
// kartu: jenis yang sudah ada cukup diganti berkasnya, bukan ditambah kembar —
// kecuali PKS/Penawaran yang memang bisa lebih dari satu. Yang tidak ada di
// daftar dipilih lewat "Lainnya", lalu namanya diketik — sama dengan formulir
// supplier.
//
// Dokumen di luar daftar wajib (yang opsional, atau baris lama dari impor
// sebelum ini) tampil di bawahnya dan bisa diganti berkasnya. Menghapus tidak
// ditawarkan.

import { useRef, useState } from "react";
import FilePicker from "@/components/FilePicker";
import { Permission, RequiredDocSlot, VendorDocument } from "@/lib/types";
import { ALL_DOC_TYPES, BOQ_DOC_TYPES, docNumberRequired, issuedDateRequired, validFromRequired } from "@/lib/documentTypes";
import { useOptions } from "@/lib/options";
import { adminFetch, isSessionExpired } from "@/lib/adminAuth";

export default function StaffDocumentsCard({
  vendorId,
  importedBy,
  documents,
  required,
  permissions,
  onSaved,
  onSessionExpired,
  embedded = false,
}: {
  vendorId: number;
  importedBy: string;
  documents: VendorDocument[];
  /** Dokumen wajib menurut isian vendornya, dari server. */
  required: RequiredDocSlot[];
  /** Tanggung jawab akun ini; unggah dokumen butuh Internal Creation. */
  permissions: Permission[];
  onSaved: () => void;
  onSessionExpired: () => void;
  /**
   * true = dipasang di dalam panel Data Master, yang sudah punya judul dan
   * penjelasannya sendiri.
   *
   * Tanpa ini kartunya membawa kotak ungu, judul, dan paragraf penjelasan
   * lengkap ke dalam bagian yang sudah menjelaskan hal yang sama — dua kepala
   * untuk satu daftar.
   */
  embedded?: boolean;
}) {
  const boleh = permissions.includes("internal_create");
  const [note, setNote] = useState("");
  const docOptions = useOptions("document_type");

  // Vendor biasa tidak menampilkan kartu ini sama sekali.
  if (!importedBy) return null;

  const rows = pairSlots(required, documents);
  const kurang = rows.filter((r) => r.slot && !r.slot.optional && !r.doc?.stored_name).length;
  // Dokumen rekening tidak ditawarkan: keduanya selalu sudah ada per rekening.
  const bankDocs = required.filter((r) => r.bank_account_id !== null).map((r) => r.doc_type);
  const dikenal = [...ALL_DOC_TYPES, ...docOptions.map((o) => o.code)];
  const opsional = dikenal.filter(
    (t, i, all) =>
      all.findIndex((x) => sameType(x, t)) === i &&
      !bankDocs.some((b) => sameType(b, t)) &&
      (BOQ_DOC_TYPES.some((b) => sameType(b, t)) || !rows.some((r) => sameType(r.docType, t)))
  );

  const kirim = async (form: FormData) => {
    setNote("");
    try {
      const res = await adminFetch(`/api/vendors/${vendorId}/staff-documents`, {
        method: "POST",
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Gagal mengunggah");
      setNote("Dokumen tersimpan.");
      onSaved();
    } catch (e) {
      if (isSessionExpired(e)) {
        onSessionExpired();
        return;
      }
      throw e;
    }
  };

  return (
    <section
      id="dokumen-vendor"
      className={
        embedded
          ? "scroll-mt-24"
          : "mb-5 scroll-mt-24 rounded-2xl border border-info-200 bg-white p-4 shadow-sm sm:p-5"
      }
    >
      {!embedded && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-jne-navy">Dokumen Vendor</h3>
            <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-zinc-500">
              Vendor ini masuk lewat impor master data, jadi dokumennya tidak ikut terbawa. Daftar di bawah dihitung
              dari datanya — negara, tipe supplier, status PKP, objek pajak, dan rekening. Unggah berkasnya sekaligus
              isi nomor dan masa berlakunya. Setiap unggahan tercatat di Riwayat Perubahan.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-info-100 px-2.5 py-1 text-[11px] font-bold text-info-700">
            Hasil impor
          </span>
        </div>
      )}

      {note && <p className="mt-3 text-xs font-semibold text-success-700">{note}</p>}
      {kurang > 0 && (
        <p className="mt-3 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-xs font-semibold text-warning-800">
          {kurang} dokumen wajib belum diunggah. Tim Tax dan Treasury baru dapat melakukan verifikasi setelah seluruh
          dokumen wajib lengkap.
        </p>
      )}

      <div className="mt-4 flex flex-col gap-2">
        {rows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-jne-border px-4 py-6 text-center text-xs text-zinc-400">
            Belum ada dokumen.
          </p>
        ) : (
          rows.map((r) => <DocRow key={r.key} row={r} boleh={boleh} onSubmit={kirim} />)
        )}
      </div>

      {boleh && <AddDocument types={opsional} known={dikenal} onSubmit={kirim} />}
    </section>
  );
}

interface Row {
  key: string;
  docType: string;
  /** Dokumen wajib yang diwakili baris ini; null = dokumen di luar daftar wajib. */
  slot: RequiredDocSlot | null;
  doc: VendorDocument | null;
}

const sameType = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Memasangkan tiap dokumen wajib dengan dokumen yang sudah ada.
 *
 * Dokumen rekening dicocokkan menurut rekeningnya. Baris lama yang belum
 * terikat rekening (bank_account_id kosong) dianggap milik rekening pertama
 * yang belum punya — vendor dengan satu rekening memang tidak perlu
 * menyebutnya.
 */
function pairSlots(required: RequiredDocSlot[], documents: VendorDocument[]): Row[] {
  const used = new Set<number>();
  const take = (pred: (d: VendorDocument) => boolean) => {
    // Yang sudah berberkas didahulukan atas baris kosong berjenis sama.
    const cands = documents.filter((d) => !used.has(d.id) && pred(d));
    const d = cands.find((x) => x.stored_name) ?? cands[0] ?? null;
    if (d) used.add(d.id);
    return d;
  };

  const rows: Row[] = required.map((slot, i) => {
    const doc =
      slot.bank_account_id === null
        ? take((d) => sameType(d.doc_type, slot.doc_type))
        : (take((d) => sameType(d.doc_type, slot.doc_type) && d.bank_account_id === slot.bank_account_id) ??
          take((d) => sameType(d.doc_type, slot.doc_type) && d.bank_account_id === null));
    return { key: `slot-${i}`, docType: slot.doc_type, slot, doc };
  });
  for (const d of documents) {
    if (!used.has(d.id)) rows.push({ key: `doc-${d.id}`, docType: d.doc_type, slot: null, doc: d });
  }
  return rows;
}

function DocRow({
  row,
  boleh,
  onSubmit,
}: {
  row: Row;
  boleh: boolean;
  onSubmit: (form: FormData) => Promise<void>;
}) {
  const { slot, doc } = row;
  const adaBerkas = !!doc?.stored_name;
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-xl border border-jne-border bg-white px-3.5 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-jne-navy">
            {row.docType}
            {slot?.bank_label && <span className="ml-1.5 text-xs font-normal text-zinc-500">· {slot.bank_label}</span>}
          </p>
          <p className="truncate text-xs text-zinc-500">
            {adaBerkas ? (
              doc?.file_name
            ) : slot?.optional ? (
              <span className="text-zinc-400">Opsional, belum diunggah</span>
            ) : (
              <span className="font-semibold text-warning-700">Berkas belum diunggah</span>
            )}
            {doc?.doc_number && <span className="ml-2 font-mono text-[11px] text-zinc-400">{doc.doc_number}</span>}
            {(doc?.valid_from || doc?.valid_to) && (
              <span className="ml-2 text-[11px] text-zinc-400">
                {doc?.valid_from ?? "…"} – {doc?.valid_to ?? "…"}
              </span>
            )}
          </p>
        </div>
        {!slot && (
          <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-bold text-zinc-500">
            Di luar daftar wajib
          </span>
        )}
        {boleh && !open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className={
              adaBerkas
                ? "shrink-0 rounded-lg border border-jne-border px-3 py-1.5 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg"
                : "shrink-0 rounded-lg bg-jne-navy px-3 py-1.5 text-xs font-semibold text-white transition-all hover:opacity-90"
            }
          >
            {adaBerkas ? "Ganti berkas" : "Unggah berkas"}
          </button>
        )}
      </div>

      {open && (
        <UploadForm
          row={row}
          onCancel={() => setOpen(false)}
          onSubmit={async (form) => {
            await onSubmit(form);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

/** Pilihan "Lainnya": nama dokumennya diketik sendiri. */
const LAINNYA = "__lainnya__";
/** Batas panjang nama — sama dengan maxDocTypeLen di backend. */
const NAMA_MAX = 120;

/**
 * Tambah satu dokumen: pilih jenisnya dari daftar, atau "Lainnya" lalu ketik
 * namanya, kemudian formulir unggah yang sama.
 */
function AddDocument({
  types,
  known,
  onSubmit,
}: {
  types: string[];
  /** Semua nama yang dikenal sistem — tidak boleh diketik lewat "Lainnya". */
  known: string[];
  onSubmit: (form: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [jenis, setJenis] = useState("");
  const [nama, setNama] = useState("");

  const tutup = () => {
    setOpen(false);
    setJenis("");
    setNama("");
  };

  const lainnya = jenis === LAINNYA;
  const docType = lainnya ? nama.trim() : jenis;
  const namaResmi = lainnya && known.some((k) => sameType(k, docType));

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 rounded-lg border border-dashed border-jne-border px-3 py-1.5 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg"
      >
        + Tambah dokumen lain
      </button>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-jne-border bg-white px-3.5 py-2.5">
      <label className="text-[11px] font-semibold text-zinc-600">
        Jenis dokumen
        <select
          value={jenis}
          onChange={(e) => setJenis(e.target.value)}
          className="mt-1 w-full rounded-lg border border-jne-border bg-white px-2.5 py-1.5 text-xs text-jne-navy focus:border-jne-navy focus:outline-none"
        >
          <option value="">Pilih jenis dokumen…</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
          <option value={LAINNYA}>Lainnya (ketik nama dokumen)</option>
        </select>
      </label>
      {lainnya && (
        <label className="mt-2 block text-[11px] font-semibold text-zinc-600">
          Nama dokumen<span className="text-jne-red"> *</span>
          <input
            value={nama}
            maxLength={NAMA_MAX}
            onChange={(e) => setNama(e.target.value)}
            placeholder="mis. Sertifikat ISO 9001"
            className="mt-1 w-full rounded-lg border border-jne-border bg-white px-2.5 py-1.5 text-xs text-jne-navy focus:border-jne-navy focus:outline-none"
          />
          {namaResmi && (
            <span className="mt-1 block font-semibold text-jne-red">
              &quot;{docType}&quot; ada di daftar dokumen sistem — pilih dari daftar di atas.
            </span>
          )}
        </label>
      )}
      {jenis ? (
        <UploadForm
          key={jenis}
          row={{ key: "baru", docType, slot: null, doc: null }}
          blocked={
            lainnya && !docType ? "Tulis nama dokumennya dulu." : namaResmi ? "Pilih jenis ini dari daftar." : ""
          }
          onCancel={tutup}
          onSubmit={async (form) => {
            await onSubmit(form);
            tutup();
          }}
        />
      ) : (
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            onClick={tutup}
            className="rounded-lg border border-jne-border px-3 py-1.5 text-[11px] font-semibold text-zinc-600 transition hover:bg-jne-bg"
          >
            Batal
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Berkas, nomor, dan masa berlaku dikirim bersama. Mengganti berkas memperbarui
 * baris yang sama (replace_document_id) — membuat baris baru akan menghasilkan
 * dua dokumen berjenis sama yang salah satunya sudah tidak berlaku.
 */
function UploadForm({
  row,
  blocked = "",
  onCancel,
  onSubmit,
}: {
  row: Row;
  /** Alasan belum boleh disimpan (mis. nama "Lainnya" belum diketik). */
  blocked?: string;
  onCancel: () => void;
  onSubmit: (form: FormData) => Promise<void>;
}) {
  const { slot, doc } = row;
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [nomor, setNomor] = useState(doc?.doc_number ?? "");
  const [dari, setDari] = useState(doc?.valid_from ?? "");
  const [sampai, setSampai] = useState(doc?.valid_to ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const skb = !!slot?.valid_from_required || validFromRequired(row.docType);
  // NIB, Surat PKS, Surat Penawaran Harga: Tanggal Terbit wajib, tanpa
  // menuntut tanggal berakhir.
  const terbitWajib = issuedDateRequired(row.docType);
  const dariWajib = skb || terbitWajib;
  const sampaiWajib = skb || !!slot?.valid_to_required;

  const simpan = async () => {
    if (blocked) return setError(blocked);
    if (!file) return setError("Pilih berkasnya dulu.");
    if (docNumberRequired(row.docType) && !nomor.trim()) return setError("Nomor dokumen wajib diisi.");
    if (terbitWajib && !dari) return setError("Tanggal Terbit wajib diisi untuk dokumen ini.");
    if (dariWajib && !dari) return setError("Berlaku Dari wajib diisi untuk dokumen ini.");
    if (sampaiWajib && !sampai) return setError("Berlaku Sampai wajib diisi untuk dokumen ini.");
    if (dari && sampai && sampai < dari) return setError("Berlaku Sampai tidak boleh sebelum Berlaku Dari.");
    const form = new FormData();
    form.append("file", file);
    form.append("doc_type", row.docType);
    form.append("doc_number", nomor.trim());
    form.append("valid_from", dari);
    form.append("valid_to", sampai);
    const rekening = slot?.bank_account_id ?? doc?.bank_account_id;
    if (rekening) form.append("bank_account_id", String(rekening));
    if (doc) form.append("replace_document_id", String(doc.id));
    setBusy(true);
    setError("");
    try {
      await onSubmit(form);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengunggah");
    } finally {
      setBusy(false);
    }
  };

  const input =
    "w-full rounded-lg border border-jne-border bg-white px-2.5 py-1.5 text-xs text-jne-navy focus:border-jne-navy focus:outline-none";

  return (
    <div className="mt-2.5 rounded-lg border border-jne-border bg-jne-bg/40 p-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-[11px] font-semibold text-zinc-600">
          Nomor dokumen{docNumberRequired(row.docType) && <span className="text-jne-red"> *</span>}
          <input value={nomor} onChange={(e) => setNomor(e.target.value)} className={`mt-1 ${input}`} />
        </label>
        <label className="text-[11px] font-semibold text-zinc-600">
          Berlaku Dari / Terbit{dariWajib && <span className="text-jne-red"> *</span>}
          <input type="date" value={dari} onChange={(e) => setDari(e.target.value)} className={`mt-1 ${input}`} />
        </label>
        <label className="text-[11px] font-semibold text-zinc-600">
          Berlaku Sampai{sampaiWajib && <span className="text-jne-red"> *</span>}
          <input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} className={`mt-1 ${input}`} />
        </label>
      </div>
      <p className="mt-1.5 text-[11px] text-zinc-400">Kosongkan tanggal bila dokumennya tidak punya masa berlaku.</p>
      <div className="mt-2.5">
        <FilePicker
          inputRef={fileRef}
          accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
          onPick={setFile}
          className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-1.5 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
        />
      </div>

      {error && <p className="mt-2 text-[11px] font-semibold text-jne-red">{error}</p>}

      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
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
          {busy ? "Mengunggah…" : "Simpan"}
        </button>
      </div>
    </div>
  );
}
