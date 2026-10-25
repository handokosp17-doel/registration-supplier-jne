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
// Tidak ada formulir "Tambah dokumen": daftar dokumen vendor impor sudah
// ditentukan saat impor, dengan aturan dokumen wajib yang sama dengan input
// manual (importer.periksaDokumen). Yang tersisa di sini mengunggah berkas
// untuk baris yang sudah ada. Menghapus pun tidak ditawarkan: dokumen yang
// terhapus tidak bisa ditambahkan kembali dari sini.

import { useRef, useState } from "react";
import FilePicker from "@/components/FilePicker";
import { VendorDocument } from "@/lib/types";
import { adminFetch, isSessionExpired } from "@/lib/adminAuth";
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
              di dalam sel Excel. Unggah berkasnya di sini. Setiap unggahan dan penggantian tercatat di Riwayat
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
            <DocRow key={d.id} doc={d} boleh={boleh} busy={busy} onReplace={kirim} />
          ))
        )}
      </div>

    </section>
  );
}

function DocRow({
  doc,
  boleh,
  busy,
  onReplace,
}: {
  doc: VendorDocument;
  boleh: boolean;
  busy: boolean;
  onReplace: (form: FormData) => Promise<void>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);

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
        </>
      )}
    </div>
  );
}
