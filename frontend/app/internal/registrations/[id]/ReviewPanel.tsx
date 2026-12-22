"use client";

// Panel verifikasi — satu-satunya tempat data registrasi ditampilkan.
//
// Verifikasi berjalan paralel: tiap role hanya memutuskan bagiannya sendiri
// (Procurement → identitas & dokumen, Tax → perpajakan, Finance → bank).
// Bagian role lain tetap terlihat sebagai konteks, tapi checkbox-nya mati dan
// keputusan mereka tampil apa adanya.
//
// Tata letaknya dua kolom di layar lebar: navigasi bagian yang menempel di kiri,
// isi di kanan — halaman ini bisa panjang dan reviewer perlu tahu di mana dia
// berada serta apa yang masih tersisa.

import { useEffect, useMemo, useState } from "react";
import { FieldChange, FieldRef, FieldReview, FieldReviewEvent, ReviewStatus, RoleProgress, STATUS_LABEL, Scope, Vendor } from "@/lib/types";
import { adminFetch, hasAdminSession, isSessionExpired } from "@/lib/adminAuth";
import { staffFileUrl } from "@/lib/documents";
import DocumentPreview from "@/components/DocumentPreview";
import { FieldValue, FieldWarning } from "@/components/FieldValue";
import { Decision, ReviewResponse } from "./reviewTypes";
// Daftar kolom dipakai bersama sisi supplier. Menyalinnya ke sini akan
// membuat keduanya bisa berbeda diam-diam — persis cara bug lama lahir.
import { columnsOf, fixKeysOf } from "@/lib/fieldColumns";
import { kodeBoqApplies } from "@/lib/taxObjects";
import MaskedNumber, { isPhoneField } from "@/components/MaskedNumber";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useLeaveGuard } from "@/components/useLeaveGuard";
// Koreksi tim internal duduk di baris yang sama dengan Setuju/Tolak, karena di
// situlah salah ketik ditemukan. Kontrolnya sendiri ada di komponen terpisah
// supaya panel ini tidak ikut memikul aturan pengisian tiap kolom.
import StaffFieldFix, { isDocumentKey, StaffFixButton } from "@/components/StaffFieldFix";

/** Satu bagian pada halaman: sekelompok field dengan judul dan jangkar navigasi. */
interface Section {
  id: string;
  name: string;
  scope: Scope;
  fields: FieldRef[];
}

export default function ReviewPanel({
  data,
  onDecided,
  onSessionExpired,
}: {
  data: ReviewResponse;
  onDecided: () => void;
  onSessionExpired: () => void;
}) {
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [token, setToken] = useState("");
  // Isi keputusan yang terakhir tersimpan di server — pembanding "ada yang
  // belum disimpan" untuk pengingat keluar halaman.
  const [baseline, setBaseline] = useState("[]");
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [result, setResult] = useState<null | { kind: "save" | "submit"; approved: number; rejected: number }>(null);

  useEffect(() => {
    // Hanya penanda "sudah masuk"; tautan dokumen membawa sesinya lewat cookie.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(hasAdminSession() ? "session" : "");
  }, []);

  // Isi awal dari keputusan role ini yang sudah tersimpan.
  useEffect(() => {
    const mine = new Set(data.my_field_keys);
    const saved: Record<string, Decision> = {};
    data.reviews.forEach((r) => {
      if (mine.has(r.field_key)) {
        saved[r.field_key] = { status: r.status, note: r.note, columns: r.columns ?? [] };
      }
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDecisions(saved);
    setBaseline(serializeDecisions(saved));
  }, [data]);

  const myKeys = useMemo(() => new Set(data.my_field_keys), [data.my_field_keys]);

  // Persetujuan dari putaran sebelumnya atas data yang tidak berubah: terkunci,
  // tidak diperiksa ulang. Server menolak perubahan atasnya dengan aturan yang sama.
  const lockedKeys = useMemo(
    () => new Set(data.reviews.filter((r) => r.locked && myKeys.has(r.field_key)).map((r) => r.field_key)),
    [data.reviews, myKeys]
  );

  // Field otomatis tidak masuk panel verifikasi: tidak ada yang bisa dicentang
  // dari nilai buatan sistem, dan kalau ikut tampil, penghitung "sisa data"
  // pada navigasi tidak akan pernah bisa mencapai nol.
  // Nilainya tetap terlihat sebagai informasi di kepala halaman.
  const reviewableFields = useMemo(() => data.fields.filter((f) => !f.system), [data.fields]);
  const sections = useMemo(() => buildSections(reviewableFields), [reviewableFields]);

  // Keputusan role lain, untuk ditampilkan read-only.
  const othersDecisions = useMemo(() => {
    const map: Record<string, FieldReview> = {};
    data.reviews.forEach((r) => {
      if (!myKeys.has(r.field_key)) map[r.field_key] = r;
    });
    return map;
  }, [data.reviews, myKeys]);

  const total = myKeys.size;
  const decidedCount = Object.keys(decisions).length;
  const rejectedCount = Object.values(decisions).filter((d) => d.status === "rejected").length;
  const missingNote = Object.values(decisions).some((d) => d.status === "rejected" && !d.note.trim());

  /**
   * Baris majemuk yang ditolak tanpa menyebut kolomnya.
   *
   * Dulu daftar kosong berarti "seluruh baris", dan itu keliru sebagai NILAI
   * BAWAAN: menolak nomor rekening lalu lupa mencentang membuka keenam kolom
   * rekening untuk supplier — persis kebalikan dari yang dimaksud verifikator,
   * tanpa satu pun tanda bahwa ada yang terlewat.
   *
   * Sekarang wajib disebut. Kalau memang seluruh baris yang salah, ada tombol
   * "pilih semua" satu klik. Yang hilang cuma satu klik; yang didapat adalah
   * tidak ada lagi penolakan yang diam-diam melebar.
   */
  const missingColumns = Object.entries(decisions).some(
    ([key, d]) => d.status === "rejected" && columnsOf(key).length > 0 && (d.columns ?? []).length === 0
  );

  const blocked = missingNote || missingColumns;
  const warningCount = reviewableFields.filter((f) => f.warning_level === "danger").length;

  const docsPending = Boolean(data.docs_pending_upload);
  const missingDocs = data.missing_required_documents ?? [];
  const missingDocLabels = missingDocs.map((s) =>
    s.bank_label ? `${s.doc_type} (${s.bank_label})` : s.doc_type
  );
  const canUploadDocs = (data.my_permissions ?? []).includes("internal_create");
  const editable = data.can_review && !docsPending;

  // Pengingat keluar halaman (UAT 2026-11-26): masih ada centang yang belum
  // disimpan, atau langkah 2 permintaan ubah data belum diselesaikan.
  const approvedCount = Object.values(decisions).filter((d) => d.status === "approved").length;
  const dirty = editable && serializeDecisions(decisions) !== baseline;
  const step2Pending = editable && !!data.edit_reverify && !data.signed_off && result?.kind !== "submit";
  const leaveGuard = useLeaveGuard(dirty || step2Pending);

  // Kunci field yang sedang diajukan perubahannya. Dipakai menandai barisnya
  // supaya approver tahu mana yang sedang ditunggu keputusannya, dan mana yang
  // memang sudah selesai dan tidak perlu disentuh lagi.
  const pendingEdit = new Set(data.pending_edit_keys ?? []);
  const pendingFix = new Set(data.pending_correction_keys ?? []);
  const staffEdits = data.staff_edit_keys ?? {};

  // Pada putaran perbaikan, data yang sudah disetujui sebelumnya tetap sah dan
  // keputusannya sudah terisi. Jadi field bagian saya yang BELUM berkeputusan
  // adalah tepat yang perlu dicek ulang — entah karena dulu ditolak, atau karena
  // isinya baru diubah supplier.
  const isRevision = data.vendor.revision > 0;
  const recheckCount = isRevision ? total - decidedCount : 0;
  const needsRecheck = (key: string) => isRevision && myKeys.has(key) && !decisions[key];

  const toggle = (key: string, status: ReviewStatus) =>
    setDecisions((prev) => {
      if (lockedKeys.has(key)) return prev;
      // Klik ulang pada pilihan yang sama membatalkan keputusan.
      if (prev[key]?.status === status) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      // columns ikut dibawa: berpindah dari Setuju ke Tolak tidak boleh
      // menghapus kolom yang sudah dicentang sebelumnya.
      return { ...prev, [key]: { status, note: prev[key]?.note ?? "", columns: prev[key]?.columns ?? [] } };
    });

  // note dan columns ditulis lewat jalur berbeda tetapi menghuni objek yang
  // sama, jadi masing-masing WAJIB menyalin sisanya. Versi pertama tidak,
  // sehingga mengetik alasan penolakan diam-diam menghapus centang kolomnya.
  const setNote = (key: string, note: string) =>
    setDecisions((prev) => ({
      ...prev,
      [key]: {
        status: prev[key]?.status ?? "rejected",
        note,
        columns: prev[key]?.columns ?? [],
      },
    }));

  /** Centang/hapus centang satu kolom pada baris yang ditolak. */
  const toggleColumn = (key: string, col: string) =>
    setDecisions((prev) => {
      const cur = prev[key];
      if (!cur) return prev;
      const cols = cur.columns ?? [];
      const next = cols.includes(col) ? cols.filter((c) => c !== col) : [...cols, col];
      return { ...prev, [key]: { ...cur, columns: next } };
    });

  /**
   * Pilih atau kosongkan seluruh kolom sekaligus.
   *
   * Ada supaya "memang seluruh baris yang salah" tetap satu klik. Tanpa ini,
   * mewajibkan pemilihan kolom akan menghukum kasus yang sah — dan aturan yang
   * menghukum pemakaian yang benar adalah aturan yang dicari-carikan jalan
   * pintasnya.
   */
  const toggleAllColumns = (key: string) =>
    setDecisions((prev) => {
      const cur = prev[key];
      if (!cur) return prev;
      const all = rejectableColumnsOf(key, data.vendor).map((c) => c.col);
      const done = (cur.columns ?? []).length === all.length;
      return { ...prev, [key]: { ...cur, columns: done ? [] : all } };
    });

  const approveRemaining = () =>
    setDecisions((prev) => {
      const next = { ...prev };
      data.my_field_keys.forEach((key) => {
        if (!next[key]) next[key] = { status: "approved", note: "" };
      });
      return next;
    });

  const send = async (action: "save" | "submit") => {
    setBusy(true);
    setErr("");
    setInfo("");
    try {
      const res = await adminFetch(`/api/vendors/${data.vendor.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          decisions: Object.entries(decisions).map(([field_key, d]) => ({
            field_key,
            status: d.status,
            note: d.note,
            columns: d.status === "rejected" ? (d.columns ?? []) : [],
          })),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        const missing: string[] = d.missing ?? [];
        throw new Error(
          missing.length
            ? `${d.error}: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}`
            : d.error || "Gagal mengirim keputusan"
        );
      }

      setBaseline(serializeDecisions(decisions));
      // Hasilnya diumumkan lewat pop-up. Untuk Selesaikan, data baru dimuat
      // ulang setelah pop-up ditutup (onDecided) supaya progres seluruh role
      // ikut ter-update tanpa memotong pemberitahuannya.
      setResult({ kind: action, approved: approvedCount, rejected: rejectedCount });
    } catch (e) {
      if (isSessionExpired(e)) return;
      setErr(e instanceof Error ? e.message : "Gagal mengirim keputusan");
    } finally {
      setBusy(false);
    }
  };

  return (
    // mb-8: bar tombol di bawah melekat (sticky) dan berhenti di ujung panel.
    // Tanpa jarak, ia menempel ke tepi atas kartu berikutnya (Dokumen Vendor).
    <div className="mb-8 lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-6">
      <SectionNav
        sections={sections}
        myKeys={myKeys}
        decisions={decisions}
        othersDecisions={othersDecisions}
      />

      <section>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold text-jne-navy">Verifikasi data</h2>
          <p className="text-xs text-zinc-400">{reviewableFields.length} data perlu diperiksa</p>
        </div>

        {data.role_count > 1 && <ProgressBoard progress={data.progress} myRole={data.my_team || data.my_role} />}

        <StatusBanner data={data} />

        {docsPending && (
          <div className="mb-4 rounded-xl border border-warning-200 bg-warning-50 px-4 py-3 text-xs leading-relaxed text-warning-900">
            <p className="font-bold">
              Menunggu kelengkapan dokumen wajib oleh Procurement ({missingDocs.length} belum diunggah).
            </p>
            <p className="mt-1">
              Tim Tax dan Treasury belum dapat menyetujui, menolak, atau menyelesaikan verifikasi sebelum seluruh
              dokumen wajib diunggah satu per satu untuk vendor ini.
            </p>
            {missingDocLabels.length > 0 && (
              <p className="mt-1.5">
                Belum diunggah: <span className="font-semibold">{missingDocLabels.join(", ")}</span>.
              </p>
            )}
            {canUploadDocs && (
              <a
                href="#dokumen-vendor"
                className="mt-2 inline-flex items-center gap-1 rounded-lg bg-jne-navy px-3 py-1.5 text-xs font-semibold text-white transition-all hover:opacity-90"
              >
                Lengkapi dokumen sekarang ↑
              </a>
            )}
          </div>
        )}

        {step2Pending && (
          <div className="mb-4 rounded-xl border border-warning-200 bg-warning-50 px-4 py-3 text-xs leading-relaxed text-warning-900">
            <span className="font-bold">Permintaan ubah data — langkah 2 dari 2.</span> Permintaannya sudah
            disetujui dan datanya sudah diperbarui. Periksa data bagian Anda di bawah, lalu tekan{" "}
            <span className="font-bold">Selesaikan Bagian Saya</span>. Sampai itu, registrasi tetap menunggu
            verifikasi.
          </div>
        )}

        {editable && isRevision && (
          <div className="mb-4 rounded-xl border border-warning-200 bg-warning-50 px-4 py-3 text-xs leading-relaxed text-warning-900">
            <span className="font-bold">Perbaikan ke-{data.vendor.revision}.</span>{" "}
            {recheckCount > 0 ? (
              <>
                Cukup periksa <span className="font-bold">{recheckCount} data</span> bertanda{" "}
                <span className="rounded bg-warning-200/70 px-1 py-0.5 font-bold">Perlu dicek ulang</span> — sisanya
                sudah disetujui pada putaran sebelumnya, tidak berubah, dan keputusannya terkunci.
              </>
            ) : (
              <>Tidak ada data bagian Anda yang perlu dicek ulang. Langsung kunci saja.</>
            )}
          </div>
        )}

        {warningCount > 0 && (
          <div className="mb-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-xs font-semibold text-jne-red">
            ⚠ {warningCount} dokumen masa berlakunya sudah habis — cari tanda merah di bawah.
          </div>
        )}

        {err && (
          <div className="mb-3 rounded-xl border border-danger-200 bg-danger-50 px-4 py-2.5 text-xs font-medium text-jne-red">
            {err}
          </div>
        )}
        {info && (
          <div className="mb-3 rounded-xl border border-success-200 bg-success-50 px-4 py-2.5 text-xs font-medium text-success-800">
            {info}
          </div>
        )}

        {editable && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-jne-border bg-white px-4 py-3 shadow-sm">
            <p className="mr-auto text-xs text-zinc-600">
              Bagian Anda: <span className="font-bold text-jne-navy">{decidedCount}</span> dari {total} data
              {rejectedCount > 0 && <span className="ml-2 font-semibold text-jne-red">· {rejectedCount} ditolak</span>}
            </p>
            <button
              onClick={approveRemaining}
              className="rounded-lg border border-jne-border px-3 py-1.5 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg"
            >
              ✓ Setujui sisanya
            </button>
            <button
              onClick={() =>
                // Yang terkunci tidak ikut dikosongkan: keputusannya bukan milik putaran ini.
                setDecisions((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => lockedKeys.has(k))))
              }
              className="rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-500 hover:text-jne-navy"
            >
              Reset
            </button>
          </div>
        )}

        {sections.map((s) => {
          const mine = myKeys.has(s.fields[0].key);
          return (
            <div
              key={s.id}
              id={s.id}
              className="mb-4 scroll-mt-24 overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm"
            >
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border-b border-jne-border px-5 py-2.5 ${
                  mine ? "bg-jne-bg/60" : "bg-zinc-50"
                }`}
              >
                <h3 className="text-[11px] font-bold uppercase tracking-wide text-jne-navy/70">
                  {s.name}
                  <span className="ml-2 font-normal normal-case text-zinc-400">{s.fields.length} data</span>
                </h3>
                <OwnerBadge mine={mine} owner={ownerLabel(data.progress, s.scope)} />
              </div>
              <ul className="divide-y divide-jne-border/50">
                {s.fields.map((f) => (
                  <FieldRow
                    key={f.key}
                    field={f}
                    token={token}
                    mine={myKeys.has(f.key)}
                    editable={editable}
                    recheck={needsRecheck(f.key)}
                    locked={lockedKeys.has(f.key)}
                    history={data.decision_history?.[f.key]}
                    changes={data.changes_since_decision?.[f.key]}
                    decision={decisions[f.key]}
                    otherDecision={othersDecisions[f.key]}
                    onToggle={(status) => toggle(f.key, status)}
                    onNote={(note) => setNote(f.key, note)}
                    onToggleColumn={(col) => toggleColumn(f.key, col)}
                    onToggleAllColumns={() => toggleAllColumns(f.key)}
                    pendingEdit={pendingEdit.has(f.key)}
                    vendor={data.vendor}
                    canFix={data.can_correct}
                    confirmedAt={data.doc_confirmations?.[f.key]}
                    fixNeedsApproval={data.correction_needs_approval ?? true}
                    pendingFix={pendingFix.has(f.key)}
                    staffEditBy={staffEdits[f.key]}
                    dependents={data.field_dependents ?? {}}
                    onFixed={(pesan) => {
                      if (pesan) setInfo(pesan);
                      onDecided();
                    }}
                    onSessionExpired={onSessionExpired}
                  />
                ))}
              </ul>
            </div>
          );
        })}

        {editable && (
          <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-jne-border bg-white p-4 shadow-md">
            <div className="mr-auto min-w-0 basis-full space-y-1 sm:basis-auto sm:flex-1">
              {missingNote ? (
                <p className="text-xs font-medium text-jne-red">Data yang ditolak wajib diberi alasan.</p>
              ) : missingColumns ? (
                <p className="text-xs font-medium text-jne-red">
                  Sebutkan kolom mana yang salah pada data yang Anda tolak — hanya kolom itu yang akan
                  dibuka untuk supplier.
                </p>
              ) : decidedCount < total ? (
                <p className="text-xs text-zinc-500">
                  Sisa {total - decidedCount} data bagian Anda belum diputuskan.
                </p>
              ) : (
                <p className="text-xs text-zinc-500">Bagian Anda sudah lengkap.</p>
              )}
              {/* Bedanya dua tombol di kanan tidak terbaca dari namanya saja:
                  tanpa penjelasan ini, verifikator mengira Simpan Sementara
                  sudah mengirim keputusannya ke supplier. */}
              <p className="text-[11px] leading-snug text-zinc-400">
                <span className="font-semibold text-zinc-500">Simpan Sementara</span> menyimpan keputusan yang
                sudah diisi sebagai draf — boleh sebagian, masih bisa diubah, dan belum dikirim ke tim lain
                maupun supplier. Registrasi tetap di antrean sampai Anda menekan{" "}
                <span className="font-semibold text-zinc-500">Selesaikan Bagian Saya</span>.
              </p>
            </div>

            <button
              onClick={() => send("save")}
              title="Simpan keputusan sebagai draf tanpa mengunci bagian Anda. Belum dikirim ke tim lain maupun supplier."
              disabled={busy || decidedCount === 0 || blocked}
              className="rounded-lg border border-jne-navy/20 bg-jne-navy/5 px-4 py-2.5 text-sm font-semibold text-jne-navy transition-all hover:bg-jne-navy/10 disabled:opacity-50"
            >
              Simpan Sementara
            </button>
            <button
              onClick={() => setConfirmSubmit(true)}
              disabled={busy || decidedCount < total || blocked}
              className="rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white transition-all hover:bg-jne-red-dark disabled:opacity-50"
            >
              {busy
                ? "Mengirim…"
                : data.signed_off
                  ? "Perbarui Keputusan"
                  : rejectedCount > 0
                    ? `Selesaikan Bagian Saya (${rejectedCount} ditolak)`
                    : "Selesaikan Bagian Saya"}
            </button>
          </div>
        )}

        <ConfirmDialog
          open={confirmSubmit}
          title="Selesaikan bagian Anda?"
          description={
            <>
              Keputusan bagian Anda dikunci dan dilaporkan ke tim lain. Selama registrasi belum final,
              keputusan masih bisa diperbarui.
            </>
          }
          highlight={
            <>
              <span className="font-bold text-success-800">{approvedCount} data disetujui</span>
              {" · "}
              <span className={`font-bold ${rejectedCount > 0 ? "text-jne-red" : "text-zinc-500"}`}>
                {rejectedCount} data ditolak
              </span>
            </>
          }
          confirmLabel="Ya, Selesaikan"
          busy={busy}
          onConfirm={() => {
            setConfirmSubmit(false);
            void send("submit");
          }}
          onCancel={() => setConfirmSubmit(false)}
        />

        <ConfirmDialog
          open={result !== null}
          tone="success"
          hideCancel
          title={result?.kind === "save" ? "Tersimpan sebagai draf" : "Bagian Anda selesai"}
          description={
            result?.kind === "save" ? (
              <>
                Keputusan Anda tersimpan, tetapi <strong>belum dikirim</strong> ke tim lain maupun supplier.
                Lanjutkan kapan saja, lalu tekan <strong>Selesaikan Bagian Saya</strong>.
              </>
            ) : (
              <>
                Keputusan bagian Anda sudah dikirim: {result?.approved} data disetujui, {result?.rejected} data
                ditolak.
              </>
            )
          }
          confirmLabel="OK"
          onConfirm={() => {
            const kind = result?.kind;
            setResult(null);
            if (kind === "submit") onDecided();
          }}
          onCancel={() => {
            const kind = result?.kind;
            setResult(null);
            if (kind === "submit") onDecided();
          }}
        />

        <ConfirmDialog
          open={leaveGuard.pendingHref !== null}
          tone="danger"
          title="Apakah Anda yakin ingin keluar?"
          description={
            <>
              {step2Pending && (
                <span className="block">
                  Verifikasi data bagian Anda untuk permintaan ubah data ini <strong>belum selesai</strong>{" "}
                  (langkah 2). Registrasi tetap menunggu verifikasi sampai Anda menekan Selesaikan Bagian Saya.
                </span>
              )}
              {dirty && (
                <span className={`block ${step2Pending ? "mt-2" : ""}`}>
                  Ada keputusan yang <strong>belum disimpan</strong> dan akan hilang bila Anda keluar sekarang.
                  Tekan Simpan Sementara dulu untuk menyimpannya.
                </span>
              )}
            </>
          }
          confirmLabel="Keluar"
          cancelLabel="Tetap di Sini"
          onConfirm={leaveGuard.leave}
          onCancel={leaveGuard.stay}
        />
      </section>
    </div>
  );
}

/**
 * Bentuk pembanding keputusan: urut per key, alasan tanpa spasi tepi, kolom
 * diurutkan — supaya urutan centang tidak terbaca sebagai perubahan.
 */
function serializeDecisions(d: Record<string, Decision>): string {
  return JSON.stringify(
    Object.keys(d)
      .sort()
      .map((k) => [k, d[k].status, d[k].note.trim(), [...(d[k].columns ?? [])].sort()])
  );
}

// ================= Navigasi bagian =================

function SectionNav({
  sections,
  myKeys,
  decisions,
  othersDecisions,
}: {
  sections: Section[];
  myKeys: Set<string>;
  decisions: Record<string, Decision>;
  othersDecisions: Record<string, FieldReview>;
}) {
  return (
    <nav className="mb-5 lg:sticky lg:top-24 lg:mb-0 lg:self-start">
      <p className="mb-2 hidden text-[10px] font-bold uppercase tracking-wide text-zinc-400 lg:block">
        Bagian
      </p>
      <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
        {sections.map((s) => {
          const mine = myKeys.has(s.fields[0].key);
          const pending = mine
            ? s.fields.filter((f) => !decisions[f.key]).length
            : s.fields.filter((f) => !othersDecisions[f.key]).length;
          const hasDanger = s.fields.some((f) => f.warning_level === "danger");

          return (
            <li key={s.id} className="shrink-0 lg:shrink">
              <a
                href={`#${s.id}`}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                  mine
                    ? "border-jne-border bg-white text-jne-navy hover:border-jne-red/40 hover:bg-jne-bg"
                    : "border-transparent bg-zinc-100/70 text-zinc-500 hover:bg-zinc-200/70"
                }`}
              >
                <span className="flex-1 whitespace-nowrap lg:whitespace-normal">{s.name}</span>
                {hasDanger && <span title="Ada dokumen kedaluwarsa">⚠</span>}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    pending === 0
                      ? "bg-success-100 text-success-700"
                      : mine
                        ? "bg-jne-red/10 text-jne-red"
                        : "bg-zinc-200 text-zinc-500"
                  }`}
                >
                  {pending === 0 ? "✓" : pending}
                </span>
              </a>
            </li>
          );
        })}

        {/* Bukan bagian yang diverifikasi, melainkan pintasan ke riwayat
            perubahan di bawah halaman — sering dibutuhkan saat memutuskan
            "apa yang sebenarnya berubah sejak terakhir saya periksa". */}
        <li className="shrink-0 lg:shrink">
          <a
            href="#riwayat-perubahan"
            className="flex items-center gap-2 rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs font-semibold text-zinc-500 transition-all hover:border-jne-navy/40 hover:text-jne-navy"
          >
            <span className="flex-1 whitespace-nowrap lg:whitespace-normal">Riwayat Perubahan</span>
            <span aria-hidden>↓</span>
          </a>
        </li>
      </ul>
      <p className="mt-2 hidden text-[10px] leading-relaxed text-zinc-400 lg:block">
        Angka = data yang belum diputuskan. Bagian abu-abu adalah tanggung jawab role lain.
      </p>
    </nav>
  );
}

// ================= Papan progres =================

function ProgressBoard({ progress, myRole }: { progress: RoleProgress[]; myRole: string }) {
  return (
    <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
      {progress.map((p) => {
        const isMine = p.role === myRole;
        return (
          <div
            key={p.role}
            className={`rounded-xl border p-3 ${
              p.done
                ? p.rejected > 0
                  ? "border-danger-200 bg-danger-50/60"
                  : "border-success-200 bg-success-50/60"
                : isMine
                  ? "border-jne-red/40 bg-white shadow-sm"
                  : "border-jne-border bg-white"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-jne-navy">
                {p.role_label}
                {isMine && <span className="ml-1 text-[10px] font-semibold text-jne-red">(Anda)</span>}
              </p>
              <span className="text-[10px] font-bold uppercase tracking-wide text-zinc-400">
                {p.done ? (p.rejected > 0 ? "Ditolak" : "Selesai") : "Berjalan"}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-500">{p.scope_label}</p>
            <p className="mt-1.5 text-[11px] text-zinc-600">
              {p.decided}/{p.total} data diputuskan
              {p.rejected > 0 && <span className="font-semibold text-jne-red"> · {p.rejected} ditolak</span>}
            </p>
            {p.done && (
              <p className="mt-1 text-[10px] leading-relaxed text-zinc-500">
                {p.rejected > 0 ? "Ditolak" : "Disetujui"} oleh{" "}
                <span className="font-bold text-jne-navy">{p.reviewer || "—"}</span>
                {p.signed_at && <span className="text-zinc-400"> · {p.signed_at}</span>}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function StatusBanner({ data }: { data: ReviewResponse }) {
  const waiting = data.progress.filter((p) => !p.done && p.role !== (data.my_team || data.my_role));
  const waitingNames = waiting.map((p) => p.role_label).join(" dan ");

  // Sudah mengunci, tapi verifikasi keseluruhan belum selesai: keputusan masih
  // boleh diperbaiki. Ini yang membedakan "tersimpan" dari "final".
  if (data.can_review && data.signed_off) {
    return (
      <div className="mb-4 rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-xs leading-relaxed text-success-900">
        <span className="font-bold">Bagian Anda sudah tersimpan.</span>{" "}
        {waiting.length > 0
          ? `Menunggu ${waitingNames} menyelesaikan bagiannya — email baru dikirim ke supplier setelah semua bagian selesai.`
          : "Menunggu bagian lain diselesaikan."}{" "}
        Anda masih bisa mengubah keputusan di bawah selama hasilnya belum final.
      </div>
    );
  }

  if (data.can_review) {
    if (data.role_count > 1) {
      return (
        <div className="mb-4 rounded-xl border border-jne-border bg-white px-4 py-3 text-xs leading-relaxed text-zinc-600">
          Anda bertugas memverifikasi <span className="font-semibold text-jne-navy">{data.my_scope_label}</span>.
          Bagian role lain hanya bisa dibaca.
          {waiting.length > 0 && (
            <>
              {" "}
              Setelah Anda menyimpan, registrasi masih menunggu{" "}
              <span className="font-semibold text-jne-navy">{waitingNames}</span> sebelum hasilnya dikirim ke
              supplier.
            </>
          )}
        </div>
      );
    }
    return null;
  }

  return (
    <div className="mb-4 rounded-xl border border-warning-200 bg-warning-50 px-4 py-3 text-xs font-medium leading-relaxed text-warning-800">
      {data.status === "submitted"
        ? `Registrasi ini menunggu verifikasi, tetapi tidak ada bagian yang menjadi tanggung jawab role Anda (${data.my_role_label}).`
        : `Registrasi berstatus "${STATUS_LABEL[data.status]}" — sudah final, keputusan di bawah tidak bisa diubah lagi.`}
    </div>
  );
}

function OwnerBadge({ mine, owner }: { mine: boolean; owner: string }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
        mine ? "bg-jne-red/10 text-jne-red" : "bg-zinc-200/70 text-zinc-500"
      }`}
    >
      {mine ? "Bagian Anda" : owner ? `Bagian ${owner}` : "Bagian role lain"}
    </span>
  );
}

/** ownerLabel mencari role yang bertanggung jawab atas sebuah bagian. */
function ownerLabel(progress: RoleProgress[], scope: Scope): string {
  return progress.find((p) => p.scopes.includes(scope))?.role_label ?? "";
}

/** buildSections mempertahankan urutan dari backend, hanya menyatukan yang berdampingan. */
function buildSections(fields: FieldRef[]): Section[] {
  const sections: Section[] = [];
  fields.forEach((f) => {
    const last = sections[sections.length - 1];
    if (last && last.name === f.group) {
      last.fields.push(f);
      return;
    }
    sections.push({ id: slugify(f.group), name: f.group, scope: f.scope, fields: [f] });
  });
  return sections;
}

function slugify(text: string): string {
  return (
    "bagian-" +
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
  );
}

// ================= Baris field =================

/**
 * Kolom yang bisa dipilih verifikator sebagai "yang salah".
 *
 * Kode BOQ tidak ditawarkan untuk objek pajak tanpa Kode BOQ (Pembelian
 * Barang): kolomnya tidak pernah tampil di layar supplier, jadi menolaknya
 * membuka baris yang tidak punya satu pun kotak untuk diperbaiki. Server ikut
 * menjaganya (vendor/kodeboq_unlock.go).
 */
function rejectableColumnsOf(key: string, vendor: Vendor) {
  const cols = columnsOf(key);
  if (!key.startsWith("mapping.")) return cols;
  const m = vendor.mappings?.find((x) => String(x.id) === key.split(".")[1]);
  return m && !kodeBoqApplies(m.object_category ?? "") ? cols.filter((c) => c.col !== "kode_boq") : cols;
}

function FieldRow({
  field,
  token,
  mine,
  editable,
  recheck,
  locked,
  history,
  changes,
  decision,
  otherDecision,
  onToggle,
  onNote,
  onToggleColumn,
  onToggleAllColumns,
  pendingEdit,
  vendor,
  canFix,
  fixNeedsApproval,
  pendingFix,
  staffEditBy,
  confirmedAt,
  dependents,
  onFixed,
  onSessionExpired,
}: {
  field: FieldRef;
  token: string;
  vendor: Vendor;
  /**
   * Akun ini boleh mengedit registrasi. Tombolnya hanya muncul pada data bagian
   * tim sendiri (mine); server menegakkan batas yang sama.
   */
  canFix: boolean;
  /** Edit dari akun ini menunggu persetujuan superadmin dulu. */
  fixNeedsApproval: boolean;
  /** Data ini punya usulan edit tim internal yang belum diputuskan. */
  pendingFix: boolean;
  /** Pengedit, bila data ini sedang dicek ulang karena edit tim internal. */
  staffEditBy?: string;
  /** Dokumen: supplier menyatakan berkas lamanya sesuai saat perbaikan (tanpa unggah ulang). */
  confirmedAt?: string;
  /** Field/kolom → kolom yang ikut dibuka untuk supplier bila ia ditolak. */
  dependents: Record<string, { key: string; label: string }[]>;
  onFixed: (message: string) => void;
  onSessionExpired: () => void;
  mine: boolean;
  editable: boolean;
  /** true bila data ini sedang diajukan perubahannya dan belum diputuskan. */
  pendingEdit: boolean;
  /** true bila data ini perlu dicek ulang pada putaran perbaikan. */
  recheck: boolean;
  /** Disetujui pada putaran sebelumnya dan datanya tidak berubah: keputusannya terkunci. */
  locked: boolean;
  /** Seluruh keputusan yang pernah disimpan untuk data ini, dari yang paling lama. */
  history?: FieldReviewEvent[];
  /** Isi lama kolom-kolom yang berubah sejak data ini terakhir diputuskan. */
  changes?: FieldChange[];
  decision?: Decision;
  otherDecision?: FieldReview;
  onToggle: (status: ReviewStatus) => void;
  onNote: (note: string) => void;
  onToggleColumn: (col: string) => void;
  onToggleAllColumns: () => void;
}) {
  // Untuk field bagian role lain, tampilkan keputusan mereka apa adanya.
  const shown = mine
    ? decision
    : otherDecision
      ? { status: otherDecision.status, note: otherDecision.note }
      : undefined;
  const rejected = shown?.status === "rejected";

  // Kolom yang ikut dibuka bila penolakan ini disimpan. Baris majemuk
  // ditolak per kolom; menolak barisnya utuh (tanpa centang) sudah membuka
  // seluruh kolomnya, jadi tidak ada yang "ikut".
  const dicentang = decision?.columns ?? [];
  const sumber = columnsOf(field.key).length > 0 ? dicentang.map((c) => `${field.key}.${c}`) : [field.key];
  const ikutDibuka = Array.from(
    new Map(
      sumber
        .flatMap((k) => dependents[k] ?? [])
        .filter((d) => !dicentang.some((c) => d.key === `${field.key}.${c}`))
        .map((d) => [d.key, d.label] as const)
    ).values()
  );
  const approved = shown?.status === "approved";
  const canEdit = mine && editable && !locked;

  // Kotak koreksi dibuka dari baris ini, bukan dari dalam komponennya: tombolnya
  // duduk di kolom kanan, kotaknya melebar penuh di bawah baris.
  const [fixing, setFixing] = useState(false);

  return (
    // Baris yang ditolak diberi palang merah di tepi kiri, sekelas dengan
    // palang "perlu dicek ulang". Sebelumnya ia hanya berlatar merah sangat
    // samar, dan pada daftar puluhan baris keputusan menolak jadi sulit
    // ditemukan kembali — verifikator harus membaca kotak centang mana yang
    // tercentang, satu per satu.
    <li
      className={`py-3.5 ${
        rejected
          ? "border-l-4 border-jne-red bg-danger-50/60 pl-4 pr-5"
          : approved
            ? "border-l-4 border-success-400 bg-success-50/40 pl-4 pr-5"
            : recheck
              ? "border-l-4 border-warning-400 bg-warning-50/50 pl-4 pr-5"
              : "px-5"
      }`}
    >
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-xs font-bold text-zinc-500">
            {field.label}
            {recheck && (
              <span className="rounded bg-warning-200/70 px-1.5 py-0.5 text-[10px] font-bold text-warning-900">
                Perlu dicek ulang
              </span>
            )}
            {changes && changes.length > 0 && (
              <span className="rounded bg-info-100 px-1.5 py-0.5 text-[10px] font-bold text-info-800">
                Diubah sejak keputusan terakhir
              </span>
            )}
            {locked && mine && (
              <span
                className="rounded bg-zinc-200/80 px-1.5 py-0.5 text-[10px] font-bold text-zinc-600"
                title="Disetujui pada putaran sebelumnya dan datanya tidak berubah"
              >
                Terkunci · disetujui sebelumnya
              </span>
            )}
            {staffEditBy !== undefined && (
              <span className="rounded bg-info-100 px-1.5 py-0.5 text-[10px] font-bold text-info-900">
                Hasil edit tim internal{staffEditBy ? ` · ${staffEditBy}` : ""}
              </span>
            )}
          </p>
          <FieldValue field={field} />
          {changes && changes.length > 0 && <ChangedValues changes={changes} />}
          {/* Menolak hasil edit tim internal membatalkan editnya, bukan
              mengembalikannya ke supplier — verifikator perlu tahu itu
              sebelum mencentang Tolak. */}
          {staffEditBy !== undefined && canEdit && (
            <p className={`mt-1 text-[11px] ${rejected ? "font-semibold text-jne-red" : "text-zinc-500"}`}>
              Bila ditolak, edit ini dibatalkan dan data kembali ke isi sebelum edit. Supplier tidak
              diminta memperbaiki.
            </p>
          )}
          <FieldWarning field={field} />
          {/* Data yang tercetak di berkas ini ditolak, dan supplier memilih
              tidak mengunggah ulang: ia menyatakan berkas lamanya sudah
              sesuai. Verifikator boleh menolak lagi bila tidak setuju. */}
          {confirmedAt && (
            <p className="mt-1.5 rounded-lg border border-warning-200 bg-warning-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-warning-900">
              <span className="font-semibold">Tidak diunggah ulang:</span> supplier menyatakan berkas lama sudah
              sesuai ({confirmedAt}). Periksa lagi kecocokannya dengan data yang tadinya ditolak.
            </p>
          )}

          {/* fileName memakai stored_name karena ekstensinya terjamin utuh. */}
          {field.file_name && token && (
            <DocumentPreview
              fileName={field.file_name}
              url={staffFileUrl(field.file_name)}
              label={field.label}
              compact
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3 text-xs">
          {/* Koreksi berdiri di luar Setuju/Tolak, dan hanya pada data bagian
              tim sendiri: Procurement mengedit Supplier Identity, Tax data
              perpajakan, Treasury rekening. Data tim lain cukup dibaca. */}
          {/* Satu usulan per data: selama yang pertama belum diputuskan
              superadmin, tombolnya diganti penanda. */}
          {pendingFix ? (
            <span className="shrink-0 rounded-full bg-warning-100 px-2 py-0.5 text-[10px] font-bold text-warning-900">
              Edit menunggu Head
            </span>
          ) : (
            canFix &&
            mine &&
            !fixing &&
            (fixKeysOf(field.key).length > 0 || isDocumentKey(field.key)) && (
              <StaffFixButton onOpen={() => setFixing(true)} />
            )
          )}
          {canEdit ? (
            <>
              <Choice
                label="Setuju"
                color="text-success-700"
                accent="accent-success-600"
                checked={approved}
                onChange={() => onToggle("approved")}
              />
              <Choice
                label="Tolak"
                color="text-jne-red"
                accent="accent-danger-600"
                checked={rejected}
                onChange={() => onToggle("rejected")}
              />
              {/* Lencana keputusan, dengan bobot yang sama untuk setuju dan
                  tolak. Tanpa ini, satu-satunya perbedaan antara keduanya
                  adalah kotak centang mana yang tercentang — dan dua kotak
                  bersebelahan yang sama bentuknya tidak terbaca sekilas.
                  Baris yang belum diputuskan tidak menampilkan apa pun; yang
                  perlu terlihat adalah keputusan, bukan ketiadaannya. */}
              {(approved || rejected) && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    rejected ? "bg-danger-100 text-jne-red" : "bg-success-100 text-success-800"
                  }`}
                >
                  {rejected ? "Ditolak" : "Disetujui"}
                </span>
              )}
            </>
          ) : (
            <div className="text-right">
              {/* Data yang sedang diajukan perubahannya TIDAK tampil hijau.
                  Status registrasinya memang masih "disetujui", jadi tanpa
                  penanda ini seluruh panel tampak selesai — dan approver harus
                  mencocokkan sendiri daftar usulan di atas dengan daftar field
                  di bawah untuk tahu mana yang sedang ditunggu keputusannya. */}
              <span
                className={`inline-block rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  pendingEdit
                    ? "bg-warning-100 text-warning-900"
                    : rejected
                      ? "bg-danger-100 text-jne-red"
                      : approved
                        ? "bg-success-100 text-success-800"
                        : "bg-zinc-100 text-zinc-500"
                }`}
              >
                {pendingEdit
                  ? "Menunggu keputusan perubahan"
                  : rejected
                    ? "Ditolak"
                    : approved
                      ? "Disetujui"
                      : "Belum dicek"}
              </span>
              {/* Siapa yang memutuskan — hanya ada pada keputusan tim lain. */}
              {!mine && otherDecision?.reviewer && (
                <p className="mt-1 text-[10px] text-zinc-400">
                  oleh <span className="font-semibold text-zinc-500">{otherDecision.reviewer}</span>
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Kolom mana yang salah.
          Hanya untuk baris majemuk — rekening dan kontak punya lima sampai
          enam kolom, dan menolak salah satunya dulu berarti supplier disuruh
          meninjau ulang kelimanya. Tidak mencentang apa pun tetap sah dan
          artinya seluruh baris, persis seperti sebelum ini ada. */}
      {canFix && mine && fixing && (
        <StaffFieldFix
          vendor={vendor}
          field={field}
          needsApproval={fixNeedsApproval}
          onSaved={(pesan) => {
            setFixing(false);
            onFixed(pesan);
          }}
          onClose={() => setFixing(false)}
          onSessionExpired={onSessionExpired}
        />
      )}

      {rejected && canEdit && columnsOf(field.key).length > 0 && (
        <div className="mt-2 rounded-lg border border-danger-200 bg-white px-3 py-2">
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[11px] font-semibold text-jne-red">
              Yang salah bagian mana? <span className="font-normal">Wajib dipilih.</span>
            </p>
            <button
              type="button"
              onClick={onToggleAllColumns}
              className="text-[11px] font-semibold text-jne-navy underline-offset-2 hover:underline"
            >
              {(decision?.columns ?? []).length === rejectableColumnsOf(field.key, vendor).length
                ? "Kosongkan semua"
                : "Pilih semua"}
            </button>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {rejectableColumnsOf(field.key, vendor).map(({ col, label }) => (
              <label key={col} className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-700">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-danger-600"
                  checked={(decision?.columns ?? []).includes(col)}
                  onChange={() => onToggleColumn(col)}
                />
                {label}
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Kolom yang IKUT dibuka untuk supplier. Menolak kota tanpa membuka
          kecamatan dan kelurahannya menghasilkan alamat yang tidak ada, jadi
          server membukanya sendiri — dan verifikator perlu tahu itu sebelum
          memutuskan. */}
      {rejected && canEdit && ikutDibuka.length > 0 && (
        <p className="mt-2 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-[11px] leading-relaxed text-warning-900">
          <span className="font-semibold">Ikut dibuka untuk supplier: </span>
          {ikutDibuka.join(", ")} — isinya bergantung pada yang ditolak, jadi supplier akan mengisinya ulang.
        </p>
      )}

      {rejected && canEdit && (
        <input
          className="mt-2 w-full rounded-lg border border-danger-200 bg-white px-3 py-2 text-xs text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
          placeholder="Alasan penolakan (wajib) — dikirim ke email supplier"
          value={decision?.note ?? ""}
          onChange={(e) => onNote(e.target.value)}
        />
      )}
      {rejected && !canEdit && shown?.note && (
        <p className="mt-2 rounded-lg border border-danger-200 bg-white px-3 py-2 text-xs text-jne-red">
          <span className="font-semibold">Alasan: </span>
          {shown.note}
        </p>
      )}
      {history && history.length > 1 && <DecisionHistory history={history} />}
    </li>
  );
}

/**
 * Isi lama → isi baru dari kolom yang berubah sejak data ini terakhir
 * diputuskan. Tanpa ini verifikator melihat isi terbaru tanpa tahu apa yang
 * dulu ia tolak, dan harus membuka Riwayat Perubahan untuk mencocokkannya.
 */
function ChangedValues({ changes }: { changes: FieldChange[] }) {
  return (
    <div className="mt-2 rounded-lg border border-info-200 bg-info-50/60 px-3 py-2 text-[11px]">
      <p className="font-semibold text-info-900">Sebelumnya</p>
      <ul className="mt-1 space-y-1">
        {changes.map((c, i) => (
          <li key={i} className="text-zinc-700">
            {c.label && <span className="font-semibold">{c.label}: </span>}
            <span className="text-zinc-500 line-through decoration-zinc-400">
              {isPhoneField(undefined, c.label) && c.old_value ? <MaskedNumber value={c.old_value} /> : c.old_value || "(kosong)"}
            </span>
            {" → "}
            <span className="font-semibold text-zinc-900">
              {isPhoneField(undefined, c.label) && c.new_value ? <MaskedNumber value={c.new_value} /> : c.new_value || "(kosong)"}
            </span>
            <span className="ml-1 text-zinc-400">
              · {c.actor} · {c.changed_at}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Jejak keputusan sebuah data. Hanya muncul bila keputusannya pernah berganti
 * atau diulang di putaran lain — satu entri saja sama dengan yang sudah tampil.
 */
function DecisionHistory({ history }: { history: FieldReviewEvent[] }) {
  return (
    <details className="mt-2 text-[11px] text-zinc-500">
      <summary className="cursor-pointer select-none font-semibold text-jne-navy/70 hover:text-jne-navy">
        Riwayat keputusan ({history.length})
      </summary>
      <ol className="mt-1.5 space-y-1 border-l-2 border-jne-border pl-3">
        {[...history].reverse().map((e, i) => (
          <li key={i}>
            <span className={`font-bold ${e.status === "rejected" ? "text-jne-red" : "text-success-700"}`}>
              {e.status === "rejected" ? "Ditolak" : "Disetujui"}
            </span>
            {" · "}
            {e.role_label} · {e.reviewer} · {e.decided_at}
            {i === 0 && <span className="ml-1 text-zinc-400">(terbaru)</span>}
            {e.note && <span className="block text-zinc-600">Alasan: {e.note}</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}

function Choice({
  label,
  color,
  accent,
  checked,
  onChange,
}: {
  label: string;
  color: string;
  accent: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 font-semibold">
      <input type="checkbox" checked={checked} onChange={onChange} className={`h-4 w-4 ${accent}`} />
      <span className={color}>{label}</span>
    </label>
  );
}
