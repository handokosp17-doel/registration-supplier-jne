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

import { useRef, useState } from "react";
import FilePicker from "@/components/FilePicker";
import { VendorDocument } from "@/lib/types";
import { adminFetch, adminJson, isSessionExpired } from "@/lib/adminAuth";
import { ALL_DOC_TYPES } from "@/lib/documentTypes";
import { canSetValidity } from "./ValidityCard";

export default function StaffDocumentsCard({
  vendorId,
  importedBy,
  documents,
  myRole,
  onSaved,
  onSessionExpired,
  embedded = false,
}: {
  vendorId: number;
  importedBy: string;
  documents: VendorDocument[];
  myRole: string;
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
  const boleh = canSetValidity(myRole);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  // Vendor biasa tidak menampilkan kartu ini sama sekali.
  if (!importedBy) return null;

  const kirim = async (form: FormData) => {
    setBusy(true);
    setError("");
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
      if (isSessionExpired(e)) return onSessionExpired();
      setError(e instanceof Error ? e.message : "Gagal mengunggah");
    } finally {
      setBusy(false);
    }
  };

  const hapus = async (doc: VendorDocument) => {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const d = await adminJson<{ message: string }>(
        `/api/vendors/${vendorId}/staff-documents/${doc.id}`,
        { method: "DELETE" }
      );
      setNote(d.message);
      onSaved();
    } catch (e) {
      if (isSessionExpired(e)) return onSessionExpired();
      setError(e instanceof Error ? e.message : "Gagal menghapus");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className={
        embedded ? "" : "mb-5 rounded-2xl border border-violet-200 bg-white p-4 shadow-sm sm:p-5"
      }
    >
      {!embedded && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-jne-navy">Dokumen Vendor</h3>
            <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-zinc-500">
              Vendor ini masuk lewat impor master data, jadi dokumennya tidak ikut terbawa — berkas tidak bisa disimpan
              di dalam sel Excel. Unggah di sini. Setiap unggahan, penggantian, dan penghapusan tercatat di Riwayat
              Perubahan.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-violet-100 px-2.5 py-1 text-[11px] font-bold text-violet-700">
            Hasil impor
          </span>
        </div>
      )}

      {error && <p className="mt-3 text-xs font-semibold text-jne-red">{error}</p>}
      {note && <p className="mt-3 text-xs font-semibold text-emerald-700">{note}</p>}

      <div className="mt-4 flex flex-col gap-2">
        {documents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-jne-border px-4 py-6 text-center text-xs text-zinc-400">
            Belum ada dokumen.
          </p>
        ) : (
          documents.map((d) => (
            <DocRow key={d.id} doc={d} boleh={boleh} busy={busy} onReplace={kirim} onDelete={() => void hapus(d)} />
          ))
        )}
      </div>

      {boleh && <AddForm busy={busy} onSubmit={kirim} />}
    </section>
  );
}

function DocRow({
  doc,
  boleh,
  busy,
  onReplace,
  onDelete,
}: {
  doc: VendorDocument;
  boleh: boolean;
  busy: boolean;
  onReplace: (form: FormData) => Promise<void>;
  onDelete: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-jne-border bg-white px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-jne-navy">{doc.doc_type}</p>
        <p className="truncate text-xs text-zinc-500">
          {doc.file_name}
          {doc.doc_number && <span className="ml-2 font-mono text-[11px] text-zinc-400">{doc.doc_number}</span>}
        </p>
      </div>

      {boleh && (
        <>
          {/* Mengganti berkas memperbarui baris yang sama — nomor dokumen dan
              masa berlakunya tetap. Membuat baris baru akan menghasilkan dua
              dokumen berjenis sama yang salah satunya sudah tidak berlaku. */}
          <FilePicker
            inputRef={fileRef}
            hidden
            accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
            /* Tanpa onReject: kotaknya memang disembunyikan, tetapi pesan
               penolakannya tetap digambar di baris dokumen ini — tempat yang
               paling dekat dengan tombol yang barusan ditekan. */
            onPick={(f) => {
              if (!f) return;
              const form = new FormData();
              form.append("file", f);
              form.append("doc_type", doc.doc_type);
              form.append("replace_document_id", String(doc.id));
              void onReplace(form);
              if (fileRef.current) fileRef.current.value = "";
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="shrink-0 rounded-lg border border-jne-border px-3 py-1.5 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg disabled:opacity-40"
          >
            Unggah berkas
          </button>

          {confirming ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirming(false);
                  onDelete();
                }}
                className="shrink-0 rounded-lg bg-jne-red px-3 py-1.5 text-xs font-bold text-white transition-all hover:bg-jne-red-dark disabled:opacity-40"
              >
                Ya, hapus
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="shrink-0 rounded-lg px-2 py-1.5 text-xs font-semibold text-zinc-500 hover:text-jne-navy"
              >
                Batal
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(true)}
              className="shrink-0 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-jne-red transition-all hover:bg-red-50 disabled:opacity-40"
            >
              Hapus
            </button>
          )}
        </>
      )}
    </div>
  );
}

function AddForm({ busy, onSubmit }: { busy: boolean; onSubmit: (form: FormData) => Promise<void> }) {
  const [docType, setDocType] = useState(ALL_DOC_TYPES[0]);
  const [docNumber, setDocNumber] = useState("");
  const [validTo, setValidTo] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="mt-4 border-t border-jne-border/60 pt-4">
      <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-zinc-400">Tambah dokumen</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">Jenis dokumen</span>
          {/* Dipilih dari daftar yang sama dengan formulir supplier, bukan
              diketik: jenis dokumen yang diketik bebas tidak akan pernah cocok
              dengan yang dicari panel verifikasi maupun export. */}
          <select className={inputCls} value={docType} onChange={(e) => setDocType(e.target.value)}>
            {ALL_DOC_TYPES.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">Nomor dokumen</span>
          <input className={inputCls} value={docNumber} onChange={(e) => setDocNumber(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">Berlaku sampai</span>
          <input type="date" className={inputCls} value={validTo} onChange={(e) => setValidTo(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">Berkas</span>
          <FilePicker
            inputRef={fileRef}
            accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
            /* Berkasnya dibaca lewat ref saat tombol Unggah ditekan, bukan
               disimpan ke state. FilePicker sudah mengosongkan kotaknya bila
               terlalu besar, jadi yang terbaca nanti memang kosong. */
            onPick={() => undefined}
            className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-1.5 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
          />
        </label>
      </div>

      <div className="mt-3 flex justify-end">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            const f = fileRef.current?.files?.[0];
            if (!f) return;
            const form = new FormData();
            form.append("file", f);
            form.append("doc_type", docType);
            form.append("doc_number", docNumber);
            if (validTo) form.append("valid_to", validTo);
            void onSubmit(form).then(() => {
              setDocNumber("");
              setValidTo("");
              if (fileRef.current) fileRef.current.value = "";
            });
          }}
          className="rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-40"
        >
          {busy ? "Mengunggah…" : "Unggah"}
        </button>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";
