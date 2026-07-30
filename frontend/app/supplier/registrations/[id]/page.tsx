"use client";

// Detail satu registrasi milik supplier: status tiap field, catatan reviewer,
// dan form perbaikan untuk field yang direject.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  FieldRef,
  FieldReview,
  RegistrationStatus,
  STATUS_CLASS,
  STATUS_LABEL,
  Vendor,
  fixKeyFor,
} from "@/lib/types";
import { clearVendorSession, getVendorToken, vendorFetch, vendorJson } from "@/lib/vendorAuth";
import { vendorFileUrl } from "@/lib/documents";
import DocumentPreview from "@/components/DocumentPreview";
import { FieldValue, FieldWarning } from "@/components/FieldValue";
import ConfirmDialog from "@/components/ConfirmDialog";

interface DetailResponse {
  vendor: Vendor;
  fields: FieldRef[];
  reviews: FieldReview[];
  editable: boolean;
  /** Verifikasi dikerjakan beberapa bagian secara paralel. */
  total_parts: number;
  completed_parts: number;
}

export default function VendorRegistrationDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id;

  const [data, setData] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [token, setToken] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(getVendorToken() ?? "");
  }, []);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    vendorJson<DetailResponse>(`/api/vendor/registrations/${id}`)
      .then((d) => {
        setData(d);
        setEdits({});
        setError("");
      })
      .catch((e: Error) => {
        if (e.message === "SESSION_EXPIRED") {
          clearVendorSession();
          router.replace("/supplier/login");
          return;
        }
        setError(e.message);
      })
      .finally(() => setLoading(false));
  }, [id, router]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  const reviewByKey = useMemo(() => {
    const m: Record<string, FieldReview> = {};
    (data?.reviews ?? []).forEach((r) => (m[r.field_key] = r));
    return m;
  }, [data]);

  const rejectedFields = useMemo(
    () => (data?.fields ?? []).filter((f) => reviewByKey[f.key]?.status === "rejected"),
    [data, reviewByKey]
  );

  const groups = useMemo(() => {
    const g: { name: string; fields: FieldRef[] }[] = [];
    (data?.fields ?? []).forEach((f) => {
      const last = g[g.length - 1];
      if (last && last.name === f.group) last.fields.push(f);
      else g.push({ name: f.group, fields: [f] });
    });
    return g;
  }, [data]);

  const saveFixes = async () => {
    if (Object.keys(edits).length === 0) return;
    setSaving(true);
    setError("");
    try {
      await vendorJson(`/api/vendor/registrations/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: edits }),
      });
      setNotice("Perbaikan tersimpan. Jangan lupa kirim ulang registrasi.");
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan perbaikan");
    } finally {
      setSaving(false);
    }
  };

  // Tombol kirim: kalau masih ada perubahan yang belum disimpan, tanya dulu —
  // perubahan itu akan ikut tersimpan sebelum registrasi dikirim.
  const askSubmit = () => {
    if (Object.keys(edits).length > 0) {
      setConfirmSubmit(true);
      return;
    }
    submitAgain();
  };

  const submitAgain = async () => {
    const pending = Object.keys(edits).length;
    setConfirmSubmit(false);
    setSubmitting(true);
    setError("");
    try {
      if (pending > 0) {
        await vendorJson(`/api/vendor/registrations/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fields: edits }),
        });
      }
      // Backend menjelaskan bagian mana saja yang akan diperiksa ulang —
      // data yang sudah disetujui sebelumnya tidak diulang.
      const result = await vendorJson<{ message?: string }>(
        `/api/vendor/registrations/${id}/submit`,
        { method: "POST" }
      );
      setNotice(
        result.message ??
          "Registrasi berhasil dikirim ulang. Anda akan menerima email setelah verifikasi selesai."
      );
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengirim registrasi");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !data) {
    return <CenterMessage text="Memuat…" />;
  }
  if (!data) {
    return <CenterMessage text={error || "Registrasi tidak ditemukan"} showBack />;
  }

  const v = data.vendor;
  const status = (v.status ?? "submitted") as RegistrationStatus;

  return (
    <div className="min-h-screen bg-jne-bg pb-20">
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-3">
          <div className="flex items-center gap-3">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-11 w-auto" />
            <div className="hidden sm:block h-8 w-px bg-jne-border" />
            <div className="hidden sm:block">
              <h1 className="text-sm font-bold text-jne-navy">{v.vendor_name}</h1>
              <p className="font-mono text-[11px] text-zinc-400">{v.registration_no}</p>
            </div>
          </div>
          <Link
            href="/supplier"
            className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-jne-navy hover:bg-jne-bg"
          >
            ← Portal Supplier
          </Link>
        </div>
        <div className="jne-accent-line" />
      </header>

      <main className="mx-auto mt-6 max-w-4xl px-4">
        {/* Ringkasan status */}
        <div className="mb-5 rounded-2xl border border-jne-border bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span>
            {status === "submitted" && data.total_parts > 1 && (
              <span className="text-xs text-zinc-500">
                {data.completed_parts} dari {data.total_parts} bagian sudah diperiksa
              </span>
            )}
            {v.submitted_at && <span className="text-xs text-zinc-400">Dikirim {v.submitted_at}</span>}
          </div>
          <p className="mt-3 text-sm leading-relaxed text-zinc-600">
            {status === "approved" && "Semua data Anda sudah diverifikasi dan disetujui. Tim JNE akan menghubungi Anda untuk proses selanjutnya."}
            {status === "submitted" && "Registrasi Anda sedang diverifikasi. Anda akan menerima email begitu proses selesai."}
            {status === "rejected" &&
              `Ada ${rejectedFields.length} data yang perlu diperbaiki. Perbaiki data bertanda merah di bawah, lalu kirim ulang.`}
            {status === "draft" && "Registrasi ini belum dikirim. Lengkapi data lalu kirim untuk diverifikasi."}
          </p>
        </div>

        {notice && (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            {notice}
          </div>
        )}
        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-jne-red">{error}</div>
        )}

        {/* Daftar field */}
        {groups.map((g) => (
          <section key={g.name} className="mb-4 overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
            <h2 className="border-b border-jne-border bg-jne-bg/60 px-5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-jne-navy/70">
              {g.name}
            </h2>
            <ul className="divide-y divide-jne-border/50">
              {g.fields.map((f) => (
                <FieldRow
                  key={f.key}
                  field={f}
                  review={reviewByKey[f.key]}
                  editable={data.editable}
                  vendorId={v.id}
                  token={token}
                  draft={edits[fixKeyFor(f.key) ?? ""]}
                  onChange={(fixKey, value) => setEdits((s) => ({ ...s, [fixKey]: value }))}
                  onDocumentReplaced={load}
                />
              ))}
            </ul>
          </section>
        ))}

        {data.editable && (
          <div className="sticky bottom-4 mt-6 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-jne-border bg-white p-4 shadow-md">
            <p className="mr-auto text-xs text-zinc-500">
              {Object.keys(edits).length > 0
                ? `${Object.keys(edits).length} perubahan belum disimpan`
                : "Tidak ada perubahan yang menunggu"}
            </p>
            <button
              onClick={saveFixes}
              disabled={saving || Object.keys(edits).length === 0}
              className="rounded-lg border border-jne-border px-4 py-2.5 text-sm font-semibold text-jne-navy hover:bg-jne-bg disabled:opacity-50"
            >
              {saving ? "Menyimpan…" : "Simpan Perbaikan"}
            </button>
            <button
              onClick={askSubmit}
              disabled={submitting}
              className="rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white hover:bg-jne-red-dark disabled:opacity-50"
            >
              {submitting ? "Mengirim…" : status === "draft" ? "Kirim untuk Verifikasi" : "Kirim Ulang Registrasi"}
            </button>
          </div>
        )}
      </main>

      <ConfirmDialog
        open={confirmSubmit}
        title={status === "draft" ? "Kirim untuk verifikasi?" : "Kirim ulang registrasi?"}
        description={
          <>
            Ada <strong>{Object.keys(edits).length} perubahan</strong> yang belum disimpan. Perubahan itu akan
            disimpan lebih dulu, lalu registrasi Anda dikirim ke tim JNE untuk diverifikasi.
          </>
        }
        highlight="Setelah dikirim, data tidak bisa diubah sampai ada hasil verifikasi."
        confirmLabel="Simpan & Kirim"
        cancelLabel="Periksa Lagi"
        busy={submitting}
        onConfirm={submitAgain}
        onCancel={() => setConfirmSubmit(false)}
      />
    </div>
  );
}

function CenterMessage({ text, showBack }: { text: string; showBack?: boolean }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4">
      <div className="rounded-2xl border border-jne-border bg-white p-8 text-center shadow-sm">
        <p className="text-sm text-zinc-500">{text}</p>
        {showBack && (
          <Link href="/supplier" className="mt-4 inline-block text-sm font-semibold text-jne-red hover:underline">
            ← Kembali ke Portal Supplier
          </Link>
        )}
      </div>
    </div>
  );
}

function FieldRow({
  field,
  review,
  editable,
  vendorId,
  token,
  draft,
  onChange,
  onDocumentReplaced,
}: {
  field: FieldRef;
  review?: FieldReview;
  editable: boolean;
  vendorId: number;
  token: string;
  draft?: string;
  onChange: (fixKey: string, value: string) => void;
  onDocumentReplaced: () => void;
}) {
  const rejected = review?.status === "rejected";
  const approved = review?.status === "approved";
  const fixKey = fixKeyFor(field.key);
  const isDocument = field.key.startsWith("document.");
  const isContact = field.key.startsWith("contact.");

  return (
    <li className={`px-5 py-3.5 ${rejected ? "bg-red-50/40" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-zinc-500">{field.label}</p>
          <FieldValue field={field} />
          <FieldWarning field={field} />

          {field.system && field.system_note && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{field.system_note}</p>
          )}

          {/* Dokumen yang sudah diunggah bisa langsung dilihat tanpa membuka tab baru. */}
          {field.file_name && token && (
            <DocumentPreview
              fileName={field.file_name}
              url={vendorFileUrl(field.file_name, token)}
              label={field.label}
              compact
            />
          )}
        </div>
        {/* Field otomatis tidak diverifikasi — nilainya dihitung sistem dari
            data lain yang Anda isi, jadi tidak ada yang perlu disetujui. */}
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
            field.system
              ? "bg-zinc-100 text-zinc-500"
              : rejected
                ? "bg-red-100 text-jne-red"
                : approved
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-zinc-100 text-zinc-500"
          }`}
        >
          {field.system ? "Otomatis" : rejected ? "Perlu diperbaiki" : approved ? "Disetujui" : "Belum dicek"}
        </span>
      </div>

      {rejected && review?.note && (
        <p className="mt-2 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs text-jne-red">
          <span className="font-semibold">Catatan verifikator: </span>
          {review.note}
        </p>
      )}

      {rejected && editable && (
        <div className="mt-2.5">
          {isDocument ? (
            <DocumentReplacer
              vendorId={vendorId}
              documentId={Number(field.key.split(".")[1])}
              docType={field.label}
              onDone={onDocumentReplaced}
            />
          ) : isContact ? (
            <ContactFixer contactId={Number(field.key.split(".")[1])} onChange={onChange} />
          ) : fixKey ? (
            <input
              className="w-full rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
              placeholder="Isi data yang benar"
              value={draft ?? ""}
              onChange={(e) => onChange(fixKey, e.target.value)}
            />
          ) : (
            <p className="text-xs text-zinc-500">
              Data ini dihitung otomatis dari objek pajak. Perbaiki objek pajak terkait di bawah.
            </p>
          )}
        </div>
      )}
    </li>
  );
}

const CONTACT_FIX_FIELDS = [
  { col: "name", label: "Nama Kontak" },
  { col: "contact_type", label: "Tipe Kontak" },
  { col: "phone", label: "No. HP 1" },
  { col: "phone2", label: "No. HP 2" },
  { col: "email", label: "Email" },
];

function ContactFixer({ contactId, onChange }: { contactId: number; onChange: (fixKey: string, value: string) => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {CONTACT_FIX_FIELDS.map((f) => (
        <label key={f.col} className="block">
          <span className="mb-1 block text-[11px] font-semibold text-zinc-500">{f.label}</span>
          <input
            className="w-full rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
            placeholder="Kosongkan bila tidak diubah"
            value={values[f.col] ?? ""}
            onChange={(e) => {
              const val = e.target.value;
              setValues((s) => ({ ...s, [f.col]: val }));
              onChange(`contact.${contactId}.${f.col}`, val);
            }}
          />
        </label>
      ))}
    </div>
  );
}

function DocumentReplacer({
  vendorId,
  documentId,
  docType,
  onDone,
}: {
  vendorId: number;
  documentId: number;
  docType: string;
  onDone: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [docNumber, setDocNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("doc_type", docType);
      fd.append("doc_number", docNumber);
      fd.append("replace_document_id", String(documentId));
      fd.append("file", file);
      const res = await vendorFetch(`/api/vendors/${vendorId}/documents`, { method: "POST", body: fd });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Gagal mengunggah dokumen");
      setFile(null);
      setDocNumber("");
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal mengunggah dokumen");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-jne-border bg-white p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-semibold text-zinc-500">File pengganti</span>
          <input
            type="file"
            accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="w-full text-xs text-zinc-600 file:mr-2 file:rounded-md file:border-0 file:bg-jne-navy/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-jne-navy"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-semibold text-zinc-500">Nomor dokumen</span>
          <input
            className="w-full rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
            value={docNumber}
            onChange={(e) => setDocNumber(e.target.value)}
          />
        </label>
      </div>
      {err && <p className="mt-2 text-xs font-medium text-jne-red">{err}</p>}
      <button
        onClick={upload}
        disabled={!file || busy}
        className="mt-2 rounded-lg bg-jne-navy px-4 py-2 text-xs font-bold text-white hover:bg-jne-navy/90 disabled:opacity-50"
      >
        {busy ? "Mengunggah…" : "Ganti Dokumen"}
      </button>
    </div>
  );
}
