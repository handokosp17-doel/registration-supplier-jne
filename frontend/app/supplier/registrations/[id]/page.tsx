"use client";

// Detail satu registrasi milik supplier.
//
// Datanya ditampilkan HANYA SEKALI. Satu baris field bisa berperan tiga macam,
// tergantung keadaan:
//
//	biasa     — hanya menampilkan nilainya
//	terbuka   — kolom isian muncul langsung di baris itu (ditolak reviewer,
//	            atau permintaan ubahnya sudah disetujui Procurement)
//	mode ubah — muncul kotak centang untuk memilih data yang ingin diajukan
//
// Sebelumnya panel perbaikan dan formulir pengajuan punya daftar fieldnya
// sendiri-sendiri, jadi supplier membaca data yang sama sampai tiga kali dan
// harus mencocokkan mana yang mana. Sekarang semuanya menempel pada barisnya.
//
// Yang menentukan sebuah kolom boleh diisi adalah daftar `unlocked` dari server,
// bukan status keputusan reviewer — menyimpan perbaikan tidak lagi membuat
// kolomnya menghilang.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  EditRequest,
  FieldBlock,
  FieldRef,
  FieldReview,
  FieldRule,
  RegistrationStatus,
  UNLOCK_LABEL,
  UnlockReason,
  Vendor,
} from "@/lib/types";
import { clearVendorSession, getVendorToken, vendorFetch, vendorJson } from "@/lib/vendorAuth";
import { vendorFileUrl } from "@/lib/documents";
import DocumentPreview from "@/components/DocumentPreview";
import { FieldValue, FieldWarning } from "@/components/FieldValue";
import ConfirmDialog from "@/components/ConfirmDialog";
import { serverLabel, useI18n } from "@/lib/i18n";
import LanguageToggle from "@/components/LanguageToggle";
import RegistrationTimeline from "../../RegistrationTimeline";
import { AddressEditor, FieldEditor, fixInputCls, useFieldRules, validateValue } from "@/components/FieldEditor";
import {
  ADDRESS_KEYS,
  CONTACT_COLUMNS,
  changedProposals,
  currentValue,
  fixKeysOf,
  groupKeyOf,
  groupTitle,
} from "./fieldKeys";

interface DetailResponse {
  vendor: Vendor;
  fields: FieldRef[];
  reviews: FieldReview[];
  unlocked: Record<string, UnlockReason>;
  all_open: boolean;
  touched: Record<string, boolean>;
  editable: boolean;
  blocks: FieldBlock[];
  open_request: EditRequest | null;
  can_request: boolean;
  request_owner: string;
  total_parts: number;
  completed_parts: number;
}

export default function VendorRegistrationDetailPage() {
  const { t, tf } = useI18n();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id;

  const [data, setData] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [token, setToken] = useState("");

  // Perbaikan data
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  // Pengajuan perubahan
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  // Nilai usulan, dikunci pada key perbaikan (vendor.city, contact.7.phone, …).
  const [proposals, setProposals] = useState<Record<string, string>>({});
  // Berkas pengganti untuk field dokumen, dikunci pada key dokumennya.
  const [files, setFiles] = useState<Record<string, File>>({});
  // Alasan per paket: kunci = id blok, atau key data bila berdiri sendiri.
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [requesting, setRequesting] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState(false);

  const { ruleFor } = useFieldRules();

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

  // ?ubah=1 datang dari tombol "Ajukan Perubahan" di portal supplier.
  // Dibaca dari window, bukan useSearchParams, supaya halaman ini tidak perlu
  // dibungkus Suspense hanya untuk satu query string.
  const canRequest = data?.can_request ?? false;
  useEffect(() => {
    const openSelection = () => {
      if (!canRequest) return;
      if (new URLSearchParams(window.location.search).get("ubah") === "1") {
        setSelecting(true);
      }
    };
    openSelection();
  }, [canRequest]);

  const reviewByKey = useMemo(() => {
    const m: Record<string, FieldReview> = {};
    (data?.reviews ?? []).forEach((r) => (m[r.field_key] = r));
    return m;
  }, [data]);

  const groups = useMemo(() => {
    const g: { name: string; fields: FieldRef[] }[] = [];
    (data?.fields ?? []).forEach((f) => {
      const last = g[g.length - 1];
      if (last && last.name === f.group) last.fields.push(f);
      else g.push({ name: f.group, fields: [f] });
    });
    return g;
  }, [data]);

  const blockOf = useCallback(
    (key: string) => data?.blocks?.find((b) => b.fields.includes(key)),
    [data]
  );

  const setEdit = (fixKey: string, value: string) => setEdits((s) => ({ ...s, [fixKey]: value }));

  // "Sudah sesuai" = kirim nilai yang sekarang apa adanya. Server menghitungnya
  // sebagai peninjauan, bukan sebagai perubahan.
  const confirmField = (reviewKey: string) => {
    if (!data) return;
    const next: Record<string, string> = {};
    fixKeysOf(reviewKey).forEach((fk) => {
      next[fk] = edits[fk] ?? currentValue(data.vendor, fk);
    });
    setEdits((s) => ({ ...s, ...next }));
  };

  const saveFixes = async () => {
    if (Object.keys(edits).length === 0) return;
    setSaving(true);
    setError("");
    try {
      const res = await vendorJson<{ message?: string }>(`/api/vendor/registrations/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: edits }),
      });
      setNotice(res.message ?? t("Perubahan tersimpan dan masih bisa Anda ubah lagi."));
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Gagal menyimpan perubahan"));
    } finally {
      setSaving(false);
    }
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
      const result = await vendorJson<{ message?: string }>(
        `/api/vendor/registrations/${id}/submit`,
        { method: "POST" }
      );
      setNotice(
        result.message ??
          t("Registrasi berhasil dikirim. Anda akan menerima email setelah verifikasi selesai.")
      );
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Gagal mengirim registrasi"));
    } finally {
      setSubmitting(false);
    }
  };

  // Permintaan dikirim sebagai multipart: usulan teks dan berkas pengganti
  // berangkat bersama, jadi Procurement melihat isi perubahannya sejak awal.
  const submitRequest = async () => {
    if (!data) return;
    setConfirmRequest(false);
    setRequesting(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append(
        "payload",
        JSON.stringify({
          fields: changedProposals(data.vendor, proposals, files, data.blocks ?? [], reasons),
        })
      );
      Object.entries(files).forEach(([key, file]) => fd.append(`file.${key}`, file));

      const res = await vendorFetch(`/api/vendor/registrations/${id}/edit-requests`, {
        method: "POST",
        body: fd,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || t("Gagal mengirim permintaan"));

      setNotice(body.message ?? t("Permintaan terkirim."));
      setSelecting(false);
      setPicked([]);
      setProposals({});
      setFiles({});
      setReasons({});
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Gagal mengirim permintaan"));
    } finally {
      setRequesting(false);
    }
  };

  if (loading && !data) return <CenterMessage text={t("Memuat…")} />;
  if (!data) return <CenterMessage text={error || t("Registrasi tidak ditemukan")} showBack />;

  const v = data.vendor;
  const status = (v.status ?? "submitted") as RegistrationStatus;
  const unlocked = data.unlocked ?? {};
  const touched = data.touched ?? {};
  const openCount = Object.keys(unlocked).length;

  const isReady = (key: string) => touched[key] === true || fixKeysOf(key).some((fk) => fk in edits);
  const pendingReview = Object.keys(unlocked).filter((k) => !isReady(k)).length;
  const canSend = data.editable && pendingReview === 0;

  // Field yang akan ikut terbuka karena satu blok dengan yang dipilih.
  const extraByBlock = (data.blocks ?? []).flatMap((b) =>
    b.fields.some((f) => picked.includes(f))
      ? b.fields.filter((f) => !picked.includes(f) && data.fields.some((x) => x.key === f))
      : []
  );
  const requiredDocs = (data.blocks ?? [])
    .filter((b) => b.required_doc && b.fields.some((f) => picked.includes(f)))
    .map((b) => b.required_doc as string);

  // Field alamat diedit lewat satu pemilih bertingkat. Pemimpinnya adalah field
  // alamat pertama yang benar-benar ada di daftar DAN sedang terbuka — data lama
  // bisa saja belum punya kecamatan/kelurahan, jadi tidak boleh diasumsikan
  // Provinsi selalu hadir.
  // Berlaku untuk kedua mode: perbaikan (field terbuka) maupun pengajuan
  // (baris tercentang). Tanpa ini, provinsi dan kota jatuh ke kotak teks polos
  // saat mengajukan perubahan — persis kekeliruan yang mau dihindari.
  const addressActive = (k: string) => Boolean(unlocked[k]) || (selecting && picked.includes(k));
  const addressLead = ADDRESS_KEYS.find(
    (k) => addressActive(k) && data.fields.some((f) => f.key === k)
  );

  // Mencentang satu data ikut membuka anggota bloknya: mengubah kota tanpa
  // meninjau kecamatan dan kode posnya akan membuat alamatnya tidak konsisten,
  // dan kali ini tidak ada kesempatan memperbaikinya setelah disetujui.
  const togglePick = (key: string) => {
    const block = blockOf(key);

    // Satu blok menarik dua hal: kolom-kolom yang saling bergantung, DAN
    // dokumen pendukungnya. Mengubah nama pada NPWP tanpa mengganti kartunya
    // menghasilkan data yang tidak bisa dibuktikan — yang tercatat nama baru,
    // yang terlampir kartu lama.
    const family = block
      ? [
          ...block.fields.filter((f) => data.fields.some((x) => x.key === f)),
          ...data.fields
            .filter((f) => f.key.startsWith("document.") && f.label === block.required_doc)
            .map((f) => f.key),
        ]
      : [key];

    setPicked((s) => {
      const on = s.includes(key);
      return on ? s.filter((k) => !family.includes(k)) : [...s, ...family.filter((f) => !s.includes(f))];
    });
    if (block) {
      // Melepas centang membuang usulan yang sempat diketik untuk blok itu.
      setProposals((s) => {
        if (!picked.includes(key)) return s;
        const next = { ...s };
        family.forEach((f) => delete next[f]);
        return next;
      });
    }
  };

  const setProposal = (fixKey: string, value: string) =>
    setProposals((s) => ({ ...s, [fixKey]: value }));

  const setFile = (key: string, file: File | null) =>
    setFiles((s) => {
      const next = { ...s };
      if (file) next[key] = file;
      else delete next[key];
      return next;
    });

  // Usulan yang benar-benar berbeda dari isi sekarang.
  const pendingChanges = changedProposals(v, proposals, files, data.blocks ?? [], reasons);
  // Paket yang benar-benar berubah — hanya itu yang perlu dijelaskan.
  const activeGroups = Array.from(
    new Set(pendingChanges.map((p) => groupKeyOf(p.key, data.blocks ?? [])))
  );
  const missingReasons = activeGroups.filter((g) => !(reasons[g] ?? "").trim());

  const setReason = (group: string, value: string) =>
    setReasons((s) => ({ ...s, [group]: value }));

  /** Anggota satu paket yang isinya benar-benar berubah. */
  const changedInGroup = (group: string) =>
    pendingChanges.filter((p) => groupKeyOf(p.key, data.blocks ?? []) === group);

  return (
    <div className="min-h-screen bg-jne-bg pb-32">
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-9 w-auto shrink-0 sm:h-11" />
            <div className="hidden h-8 w-px bg-jne-border sm:block" />
            <div className="hidden sm:block">
              <h1 className="text-sm font-bold text-jne-navy">{v.vendor_name}</h1>
              <p className="font-mono text-[11px] text-zinc-400">{v.registration_no}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <LanguageToggle />
            <Link
              href="/supplier"
              className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-jne-navy hover:bg-jne-bg"
            >
              {t("← Portal Supplier")}
            </Link>
          </div>
        </div>
        <div className="jne-accent-line" />
      </header>

      <main className="mx-auto mt-6 max-w-4xl px-4">
        {/* Ringkasan status */}
        <div className="mb-5 rounded-2xl border border-jne-border bg-white p-5 shadow-sm">
          {/* Linimasa, bukan lencana status. Halaman ini dibuka justru saat
              supplier ingin tahu "sudah sampai mana", dan satu kata tidak
              menjawab itu. */}
          <RegistrationTimeline
            vendor={{
              ...v,
              total_parts: data.total_parts,
              review_stage: data.completed_parts,
              rejected_count: openCount,
              edit_request_status: data.open_request?.status,
            }}
          />

          <p className="mt-4 border-t border-jne-border/60 pt-3 text-sm leading-relaxed text-zinc-600">
            {selecting &&
              t("Centang data yang ingin diubah, isi nilai barunya langsung di baris itu, lalu tulis alasannya.")}
            {!selecting && data.open_request?.status === "pending" &&
              tf("Permintaan perubahan Anda sedang menunggu keputusan tim {team}. Anda akan menerima email begitu ada hasilnya.", { team: data.request_owner })}
            {!selecting && status === "approved" && openCount === 0 && !data.open_request &&
              t("Semua data Anda sudah diverifikasi dan disetujui. Bila ada yang perlu diperbarui, ajukan permintaan perubahan.")}
            {!selecting && status === "submitted" &&
              t("Registrasi Anda sedang diverifikasi. Anda akan menerima email begitu proses selesai.")}
            {!selecting && status === "rejected" &&
              tf("Ada {n} data yang perlu Anda periksa. Kolom isiannya ada langsung di baris datanya.", { n: openCount })}
            {!selecting && status === "draft" &&
              t("Registrasi ini belum dikirim. Lengkapi data lalu kirim untuk diverifikasi.")}
          </p>

          {data.open_request?.reason && !selecting && (
            <p className="mt-3 rounded-lg border border-jne-border bg-jne-bg/60 px-3 py-2 text-xs text-zinc-600">
              <span className="font-semibold">{t("Alasan yang Anda tulis:")} </span>
              {data.open_request.reason}
            </p>
          )}
        </div>

        {notice && (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            {notice}
          </div>
        )}
        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-jne-red">
            {error}
          </div>
        )}

        {/* Satu-satunya daftar data */}
        {groups.map((g) => (
          <section key={g.name} className="mb-4 overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
            <h2 className="border-b border-jne-border bg-jne-bg/60 px-5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-jne-navy/70">
              {t(g.name)}
            </h2>
            <ul className="divide-y divide-jne-border/50">
              {g.fields.map((f) => (
                <FieldRow
                  key={f.key}
                  vendor={v}
                  field={f}
                  review={reviewByKey[f.key]}
                  reason={unlocked[f.key]}
                  block={blockOf(f.key)}
                  ready={isReady(f.key)}
                  selecting={selecting}
                  picked={picked.includes(f.key)}
                  willOpen={extraByBlock.includes(f.key)}
                  addressRole={
                    ADDRESS_KEYS.includes(f.key) && addressLead
                      ? f.key === addressLead
                        ? "lead"
                        : "follower"
                      : undefined
                  }
                  token={token}
                  edits={edits}
                  proposals={proposals}
                  files={files}
                  groupKey={groupKeyOf(f.key, data.blocks ?? [])}
                  groupTitle={groupTitle(f.key, data.blocks ?? [], f.label)}
                  isGroupLead={
                    picked.filter((k) => groupKeyOf(k, data.blocks ?? []) === groupKeyOf(f.key, data.blocks ?? []))[0] ===
                    f.key
                  }
                  groupReason={reasons[groupKeyOf(f.key, data.blocks ?? [])] ?? ""}
                  groupChanged={changedInGroup(groupKeyOf(f.key, data.blocks ?? [])).length}
                  groupSize={
                    picked.filter((k) => groupKeyOf(k, data.blocks ?? []) === groupKeyOf(f.key, data.blocks ?? [])).length
                  }
                  onReason={setReason}
                  ruleFor={ruleFor}
                  onEdit={setEdit}
                  onProposal={setProposal}
                  onFile={setFile}
                  onConfirm={confirmField}
                  onTogglePick={togglePick}
                  onDocumentReplaced={load}
                />
              ))}
            </ul>
          </section>
        ))}
      </main>

      {/* ================= Bilah aksi ================= */}
      {selecting ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-jne-border bg-white/95 p-4 shadow-lg backdrop-blur">
          <div className="mx-auto max-w-4xl">
            <p className="mb-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] leading-relaxed text-sky-900">
              {t("Centang data yang ingin diubah, lalu")}{" "}
              <strong>{t("isi langsung nilai barunya")}</strong>{" "}
              {t("di baris itu. Perubahan belum berlaku sampai Procurement menyetujui — data yang sekarang tetap dipakai selama menunggu.")}
              {requiredDocs.length > 0 && (
                <>
                  {" "}
                  {tf("Baris {docs} ikut tercentang di atas — berkas terbarunya wajib dilampirkan karena perubahan ini harus bisa dibuktikan.", { docs: requiredDocs.join(", ") })}
                </>
              )}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-zinc-600">
                {pendingChanges.length === 0 ? (
                  <>{t("Belum ada isi yang berbeda dari data sekarang.")}</>
                ) : missingReasons.length > 0 ? (
                  <>
                    <strong className="text-jne-red">
                      {tf("{n} alasan belum diisi.", { n: missingReasons.length })}
                    </strong>{" "}
                    {t("Setiap paket dijelaskan sendiri-sendiri — kotak alasannya ada di baris pertama tiap paket di atas.")}
                  </>
                ) : (
                  <>
                    <strong>{pendingChanges.length} perubahan</strong> dalam {activeGroups.length}{" "}
                    paket, semuanya sudah ada alasannya.
                  </>
                )}
              </p>
              <div className="flex shrink-0 gap-2">
                <button
                  onClick={() => {
                    setSelecting(false);
                    setPicked([]);
                    setProposals({});
                    setFiles({});
                    setReasons({});
                  }}
                  className="rounded-lg border border-jne-border px-4 py-2.5 text-sm font-semibold text-jne-navy hover:bg-jne-bg"
                >
                  {t("Batal")}
                </button>
                <button
                  onClick={() => setConfirmRequest(true)}
                  disabled={pendingChanges.length === 0 || missingReasons.length > 0 || requesting}
                  title={
                    pendingChanges.length === 0
                      ? t("Belum ada isi yang berbeda dari data sekarang")
                      : missingReasons.length > 0
                        ? t("Masih ada paket yang belum diberi alasan")
                        : ""
                  }
                  className="rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white hover:bg-jne-red-dark disabled:opacity-50"
                >
                  {requesting ? t("Mengirim…") : tf("Ajukan {n} Perubahan", { n: pendingChanges.length })}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : data.editable ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-jne-border bg-white/95 p-4 shadow-lg backdrop-blur">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-end gap-2">
            <p className="mr-auto text-xs text-zinc-500">
              {pendingReview > 0
                ? tf("{n} data belum diperiksa", { n: pendingReview })
                : Object.keys(edits).length > 0
                  ? tf("{n} perubahan belum disimpan", { n: Object.keys(edits).length })
                  : t("Semua data sudah diperiksa")}
            </p>
            <button
              onClick={saveFixes}
              disabled={saving || Object.keys(edits).length === 0}
              className="rounded-lg border border-jne-border px-4 py-2.5 text-sm font-semibold text-jne-navy hover:bg-jne-bg disabled:opacity-50"
            >
              {saving ? t("Menyimpan…") : t("Simpan Perubahan")}
            </button>
            <button
              onClick={() => (Object.keys(edits).length > 0 ? setConfirmSubmit(true) : submitAgain())}
              disabled={submitting || !canSend}
              title={canSend ? "" : t("Periksa dulu seluruh data yang terbuka")}
              className="rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white hover:bg-jne-red-dark disabled:opacity-50"
            >
              {submitting ? t("Mengirim…") : status === "draft" ? t("Kirim untuk Verifikasi") : t("Kirim Ulang Registrasi")}
            </button>
          </div>
        </div>
      ) : data.can_request ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-jne-border bg-white/95 p-4 shadow-lg backdrop-blur">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-end gap-3">
            <p className="mr-auto text-xs leading-relaxed text-zinc-500">
              {tf("Data yang sudah disetujui tidak bisa diubah langsung — tim {team} yang memutuskan.", { team: data.request_owner })}
            </p>
            <button
              onClick={() => setSelecting(true)}
              className="rounded-lg border border-jne-navy/30 px-5 py-2.5 text-sm font-bold text-jne-navy hover:bg-jne-navy/5"
            >
              {t("Pilih Data yang Ingin Diubah")}
            </button>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmSubmit}
        title={status === "draft" ? t("Kirim untuk verifikasi?") : t("Kirim ulang registrasi?")}
        description={
          tf("Ada {n} perubahan yang belum disimpan. Perubahan itu akan disimpan lebih dulu, lalu registrasi Anda dikirim ke tim JNE untuk diverifikasi.", { n: Object.keys(edits).length })
        }
        highlight={t("Setelah dikirim, data tidak bisa diubah lagi sampai ada hasil verifikasi.")}
        confirmLabel={t("Simpan & Kirim")}
        cancelLabel={t("Periksa Lagi")}
        busy={submitting}
        onConfirm={submitAgain}
        onCancel={() => setConfirmSubmit(false)}
      />

      <ConfirmDialog
        open={confirmRequest}
        title={t("Kirim permintaan perubahan?")}
        description={
          tf("{n} perubahan dalam {groups} paket akan diajukan ke tim {team}, lengkap dengan isi baru dan alasan masing-masing.", {
            n: pendingChanges.length,
            groups: activeGroups.length,
            team: data.request_owner,
          })
        }
        highlight={t("Data Anda yang sekarang tetap berlaku sampai Procurement menyetujui. Setelah disetujui, perubahannya langsung diterapkan dan diverifikasi tim pemilik data.")}
        confirmLabel={t("Kirim Permintaan")}
        cancelLabel={t("Periksa Lagi")}
        busy={requesting}
        onConfirm={submitRequest}
        onCancel={() => setConfirmRequest(false)}
      />
    </div>
  );
}

function CenterMessage({ text, showBack }: { text: string; showBack?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4">
      <div className="rounded-2xl border border-jne-border bg-white p-6 text-center shadow-sm sm:p-8">
        <p className="text-sm text-zinc-500">{text}</p>
        {showBack && (
          <Link href="/supplier" className="mt-4 inline-block text-sm font-semibold text-jne-red hover:underline">
            {t("← Kembali ke Portal Supplier")}
          </Link>
        )}
      </div>
    </div>
  );
}

// ================= Satu baris data =================

function FieldRow({
  vendor,
  field,
  review,
  reason,
  block,
  ready,
  selecting,
  picked,
  willOpen,
  addressRole,
  token,
  edits,
  proposals,
  files,
  groupKey,
  groupTitle: groupName,
  isGroupLead,
  groupReason,
  groupChanged,
  groupSize,
  onReason,
  ruleFor,
  onEdit,
  onProposal,
  onFile,
  onConfirm,
  onTogglePick,
  onDocumentReplaced,
}: {
  vendor: Vendor;
  field: FieldRef;
  review?: FieldReview;
  /** Terisi bila field ini sedang terbuka untuk diedit. */
  reason?: UnlockReason;
  block?: FieldBlock;
  ready: boolean;
  selecting: boolean;
  picked: boolean;
  /** true = akan ikut terbuka karena satu blok dengan yang dipilih. */
  willOpen: boolean;
  /** lead = merender pemilih wilayah; follower = ikut diatur pemilih itu. */
  addressRole?: "lead" | "follower";
  token: string;
  edits: Record<string, string>;
  /** Nilai usulan saat mode pengajuan; terpisah dari edits agar tidak tercampur. */
  proposals: Record<string, string>;
  files: Record<string, File>;
  /** Paket tempat data ini bernaung: id blok, atau key-nya sendiri. */
  groupKey: string;
  groupTitle: string;
  /** true = baris pertama paket ini; di sinilah kotak alasan dipasang. */
  isGroupLead: boolean;
  groupReason: string;
  /** Berapa anggota paket yang benar-benar berubah, dan berapa yang terbuka. */
  groupChanged: number;
  groupSize: number;
  onReason: (group: string, value: string) => void;
  ruleFor: (fixKey: string) => FieldRule | undefined;
  onEdit: (fixKey: string, value: string) => void;
  onProposal: (fixKey: string, value: string) => void;
  onFile: (key: string, file: File | null) => void;
  onConfirm: (reviewKey: string) => void;
  onTogglePick: (reviewKey: string) => void;
  onDocumentReplaced: () => void;
}) {
  const { t, tf } = useI18n();
  const rejected = review?.status === "rejected";
  const approved = review?.status === "approved";
  const isDocument = field.key.startsWith("document.");
  const isContact = field.key.startsWith("contact.");
  const selectable = selecting && !field.system;

  const isAddressLead = addressRole === "lead";
  const isAddressFollower = addressRole === "follower";

  // Dua mode mengisi berbagi kontrol yang sama, hanya beda tempat menyimpan:
  // perbaikan menulis ke `edits` (langsung tersimpan), pengajuan ke `proposals`
  // (baru diterapkan bila Procurement menyetujui).
  const proposing = selecting && picked;
  const editing = Boolean(reason) || proposing;
  const store = proposing ? proposals : edits;
  const write = proposing ? onProposal : onEdit;
  const valueOf = (fk: string) => store[fk] ?? currentValue(vendor, fk);

  return (
    <li
      className={`px-5 py-3.5 ${
        reason ? "bg-amber-50/50" : picked ? "bg-sky-50/60" : willOpen ? "bg-amber-50/30" : ""
      }`}
    >
      <div className="flex items-start gap-3">
        {selectable && (
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-jne-red"
            checked={picked}
            onChange={() => onTogglePick(field.key)}
            aria-label={tf("Pilih {label}", { label: serverLabel(field.label, { t, tf }) })}
          />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-bold text-zinc-500">{serverLabel(field.label, { t, tf })}</p>
            {reason && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  reason === "rejected"
                    ? "bg-red-100 text-jne-red"
                    : reason === "requested"
                      ? "bg-sky-100 text-sky-800"
                      : "bg-amber-100 text-amber-800"
                }`}
              >
                {UNLOCK_LABEL[reason]}
              </span>
            )}
            {reason && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  ready ? "bg-emerald-100 text-emerald-800" : "bg-zinc-100 text-zinc-500"
                }`}
              >
                {ready ? t("Sudah diperiksa") : t("Belum diperiksa")}
              </span>
            )}
            {willOpen && !reason && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                {t("Ikut terbuka")}
              </span>
            )}
          </div>

          <FieldValue field={field} />
          <FieldWarning field={field} />

          {field.system && field.system_note && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{field.system_note}</p>
          )}

          {field.file_name && token && (
            <DocumentPreview
              fileName={field.file_name}
              url={vendorFileUrl(field.file_name, token)}
              label={serverLabel(field.label, { t, tf })}
              compact
            />
          )}

          {/* Alasan penolakan reviewer */}
          {rejected && review?.note && (
            <p className="mt-2 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs text-jne-red">
              <span className="font-semibold">{t("Catatan verifikator:")} </span>
              {review.note}
            </p>
          )}

          {/* Penjelasan kenapa ikut terbuka padahal tidak diminta */}
          {reason === "block" && block && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-amber-800">
              {tf("Ikut terbuka bersama {block} karena isinya saling terkait — harus diperiksa bersama supaya datanya tidak bertentangan.", { block: t(block.label) })}
            </p>
          )}
          {block?.required_doc && reason && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-amber-900">
              <strong>{tf("Wajib unggah ulang {doc}.", { doc: t(block.required_doc) })}</strong> {t(block.doc_hint ?? "")}
            </p>
          )}

          {/* ===== Kolom isian, langsung di baris ini ===== */}
          {editing && (
            <div className="mt-2.5">
              {isDocument && proposing ? (
                <ProposedFileInput
                  label={serverLabel(field.label, { t, tf })}
                  file={files[field.key]}
                  onPick={(f) => onFile(field.key, f)}
                />
              ) : isDocument ? (
                <DocumentReplacer
                  vendorId={vendor.id}
                  documentId={Number(field.key.split(".")[1])}
                  docType={field.label}
                  onDone={onDocumentReplaced}
                />
              ) : isAddressFollower ? (
                <p className="text-[11px] text-zinc-500">
                  {t("Dipilih bersama wilayah di atas.")}
                </p>
              ) : isAddressLead ? (
                <AddressEditor
                  values={Object.fromEntries(ADDRESS_KEYS.map((k) => [k, valueOf(k)]))}
                  onChange={write}
                />
              ) : isContact ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {CONTACT_COLUMNS.map(({ col, label }) => {
                    const fk = `${field.key}.${String(col)}`;
                    const rule = ruleFor(fk);
                    const err = fk in store ? validateValue(rule, valueOf(fk), { t, tf }) : null;
                    return (
                      <label key={String(col)} className="block">
                        <span className="mb-1 block text-[11px] font-semibold text-zinc-500">{label}</span>
                        <FieldEditor rule={rule} value={valueOf(fk)} onChange={(val) => write(fk, val)} />
                        {err && <p className="mt-1 text-[11px] font-medium text-jne-red">{err}</p>}
                      </label>
                    );
                  })}
                </div>
              ) : (
                <SingleEditor
                  fieldKey={field.key}
                  value={valueOf(fixKeysOf(field.key)[0] ?? "")}
                  rule={ruleFor(fixKeysOf(field.key)[0] ?? "")}
                  dirty={fixKeysOf(field.key).some((fk) => fk in store)}
                  onEdit={write}
                />
              )}

              {/* Alasan dan mitigasi paket, hanya di baris pertamanya. */}
              {proposing && isGroupLead && (
                <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50/60 p-3">
                  {groupSize > 1 && (
                    <p className="mb-2 text-[11px] leading-relaxed text-sky-900">
                      {tf("Paket {name} membuka {n} data.", { name: t(groupName), n: groupSize })}{" "}
                      <strong>
                        {groupChanged === 0
                          ? t("Belum ada yang berubah")
                          : tf("{n} di antaranya berubah", { n: groupChanged })}
                      </strong>{" "}
                      {t("— yang isinya Anda biarkan sama tidak ikut diajukan. Pindah alamat di kecamatan yang sama? Cukup ubah Alamat Lengkap; Provinsi dan Kota tidak perlu disentuh.")}
                    </p>
                  )}
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-sky-900">
                      {tf("Alasan perubahan {name}", { name: t(groupName) })} <span className="text-jne-red">*</span>
                    </span>
                    <input
                      className={fixInputCls}
                      value={groupReason}
                      maxLength={500}
                      onChange={(e) => onReason(groupKey, e.target.value)}
                      placeholder={t("mis. Kantor pindah sejak 1 Oktober 2026")}
                    />
                  </label>
                </div>
              )}

              {Boolean(reason) && !ready && !isDocument && !isAddressFollower && (
                <button
                  type="button"
                  onClick={() => onConfirm(field.key)}
                  className="mt-1.5 text-[11px] font-semibold text-jne-navy underline-offset-2 hover:underline"
                >
                  {t("Sudah sesuai, tidak perlu diubah")}
                </button>
              )}
            </div>
          )}
        </div>

        {!editing && !selectable && (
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
            {field.system ? t("Otomatis") : rejected ? t("Perlu diperbaiki") : approved ? t("Disetujui") : t("Belum dicek")}
          </span>
        )}
      </div>
    </li>
  );
}

/**
 * Berkas pengganti yang diusulkan bersama permintaan.
 *
 * Berbeda dari DocumentReplacer yang langsung menimpa berkas lama, berkas di
 * sini baru dikirim saat permintaan diajukan dan baru menggantikan yang lama
 * kalau Procurement menyetujui.
 */
function ProposedFileInput({
  label,
  file,
  onPick,
}: {
  label: string;
  file?: File;
  onPick: (file: File | null) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="rounded-lg border border-jne-border bg-white p-3">
      <label className="block">
        <span className="mb-1 block text-[11px] font-semibold text-zinc-500">
          Berkas pengganti untuk {label}
        </span>
        <input
          type="file"
          accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
          onChange={(e) => onPick(e.target.files?.[0] ?? null)}
          className="w-full text-xs text-zinc-600 file:mr-2 file:rounded-md file:border-0 file:bg-jne-navy/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-jne-navy"
        />
      </label>
      {file ? (
        <p className="mt-1.5 text-[11px] text-emerald-700">
          {t("Akan diajukan:")} <span className="font-medium">{file.name}</span>
        </p>
      ) : (
        <p className="mt-1.5 text-[11px] text-zinc-400">
          {t("Berkas lama tetap berlaku sampai permintaan Anda disetujui.")}
        </p>
      )}
    </div>
  );
}

function SingleEditor({
  fieldKey,
  value,
  rule,
  dirty,
  onEdit,
}: {
  fieldKey: string;
  value: string;
  rule?: FieldRule;
  dirty: boolean;
  onEdit: (fixKey: string, value: string) => void;
}) {
  const { t, tf } = useI18n();
  const fixKey = fixKeysOf(fieldKey)[0];
  if (!fixKey) {
    return (
      <p className="text-[11px] text-zinc-500">
        {t("Data ini dihitung otomatis. Perbaiki data sumbernya, nilainya ikut menyesuaikan.")}
      </p>
    );
  }
  const error = dirty ? validateValue(rule, value, { t, tf }) : null;
  return (
    <>
      <FieldEditor rule={rule} value={value} onChange={(val) => onEdit(fixKey, val)} />
      {rule?.hint && <p className="mt-1 text-[11px] text-zinc-400">{rule.hint}</p>}
      {error && <p className="mt-1 text-[11px] font-medium text-jne-red">{error}</p>}
    </>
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
  const { t } = useI18n();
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
      if (!res.ok) throw new Error(d.error || t("Gagal mengunggah dokumen"));
      setFile(null);
      setDocNumber("");
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("Gagal mengunggah dokumen"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-jne-border bg-white p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-semibold text-zinc-500">{t("File pengganti")}</span>
          <input
            type="file"
            accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="w-full text-xs text-zinc-600 file:mr-2 file:rounded-md file:border-0 file:bg-jne-navy/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-jne-navy"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-semibold text-zinc-500">{t("Nomor dokumen")}</span>
          <input
            className={fixInputCls}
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
        {busy ? t("Mengunggah…") : t("Ganti Dokumen")}
      </button>
    </div>
  );
}
