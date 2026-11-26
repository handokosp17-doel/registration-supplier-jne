"use client";

// Edit data oleh tim internal yang menunggu persetujuan Head Department.
//
// Edit dari PIC tidak langsung berlaku: ia diajukan, lalu Head Department
// timnya (tanggung jawab Approve Edit Internal) atau superadmin yang
// menyetujui atau menolaknya — yang mengedit dan yang menyetujui dua orang
// berbeda. Panel yang sama dipakai di tiga tempat:
//
//   halaman registrasi  — usulan untuk vendor itu saja, supaya pengusul dan
//                         verifikator tahu ada data yang sedang menunggu;
//   dashboard (Head)    — hanya usulan yang boleh diputuskan akun itu;
//   Pengaturan (admin)  — seluruh usulan, tempat superadmin bekerja.
//
// Semua staf boleh melihatnya; tombol keputusan hanya pada usulan yang server
// tandai can_decide. Server memeriksa ulang hal yang sama.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { displayCountry } from "@/lib/countries";
import { CorrectionRequest } from "@/lib/types";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import { staffFileUrl } from "@/lib/documents";
import { staffUrl } from "@/lib/staffPath";
import ConfirmDialog from "@/components/ConfirmDialog";
import MaskedNumber, { isPhoneField } from "@/components/MaskedNumber";

interface ListResponse {
  requests: CorrectionRequest[];
  can_decide: boolean;
}

const STATUS_LABEL: Record<CorrectionRequest["status"], string> = {
  pending: "Menunggu Head",
  approved: "Disetujui",
  rejected: "Ditolak",
};
const STATUS_CLASS: Record<CorrectionRequest["status"], string> = {
  pending: "bg-warning-100 text-warning-900",
  approved: "bg-success-100 text-success-800",
  rejected: "bg-danger-100 text-jne-red",
};

function waktu(s: string | null): string {
  if (!s) return "";
  const d = new Date(s);
  return Number.isNaN(d.getTime())
    ? s
    : d.toLocaleString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

export default function CorrectionRequestsPanel({
  vendorId,
  decidableOnly,
  onSessionExpired,
  onDecided,
}: {
  /** Membatasi ke satu registrasi; tanpa ini seluruh usulan ditampilkan. */
  vendorId?: number;
  /** Hanya usulan yang boleh diputuskan akun ini; panel hilang bila tidak ada. */
  decidableOnly?: boolean;
  onSessionExpired: () => void;
  /** Dipanggil setelah keputusan tersimpan, supaya halaman induk memuat ulang. */
  onDecided?: () => void;
}) {
  const [data, setData] = useState<ListResponse | null>(null);
  const [history, setHistory] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [confirm, setConfirm] = useState<{
    req: CorrectionRequest;
    approve: boolean;
  } | null>(null);

  const scoped = vendorId !== undefined;

  const load = useCallback(() => {
    const q = new URLSearchParams({ status: history ? "all" : "pending" });
    if (vendorId !== undefined) q.set("vendor_id", String(vendorId));
    adminJson<ListResponse>(`/api/corrections?${q}`)
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e: Error) => {
        if (isSessionExpired(e)) return onSessionExpired();
        setError(e.message);
      });
  }, [vendorId, history, onSessionExpired]);

  useEffect(load, [load]);

  const decide = async (req: CorrectionRequest, approve: boolean) => {
    setConfirm(null);
    setBusyId(req.id);
    setError("");
    setNotice("");
    try {
      const res = await adminJson<{ message?: string }>(`/api/corrections/${req.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approve, note: notes[req.id] ?? "" }),
      });
      setNotice(res.message ?? "Keputusan tersimpan.");
      load();
      onDecided?.();
    } catch (e) {
      if (isSessionExpired(e)) return onSessionExpired();
      setError(e instanceof Error ? e.message : "Gagal menyimpan keputusan");
    } finally {
      setBusyId(null);
    }
  };

  const requests = (data?.requests ?? []).filter((r) => !decidableOnly || r.can_decide);
  const pending = requests.filter((r) => r.status === "pending").length;
  // Di halaman registrasi dan di dashboard Head, panelnya hanya muncul bila
  // ada yang menunggu.
  if ((scoped || decidableOnly) && requests.length === 0 && !error) return null;

  return (
    <section className="mb-5 overflow-hidden rounded-2xl border border-warning-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center gap-2 border-b border-jne-border bg-warning-50/60 px-5 py-3">
        <h2 className="text-sm font-bold text-jne-navy">Edit Tim Internal</h2>
        <span className="rounded-full bg-warning-100 px-2 py-0.5 text-[11px] font-bold text-warning-900">
          {pending} menunggu persetujuan
        </span>
        {!scoped && !decidableOnly && (
          <label className="ml-auto flex items-center gap-1.5 text-[11px] text-zinc-500">
            <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} />
            Tampilkan yang sudah diputuskan
          </label>
        )}
        {scoped && data && !requests.some((r) => r.can_decide) && (
          <span className="ml-auto text-[11px] text-zinc-500">
            Diputuskan Head Department tim pengusul (atau superadmin)
          </span>
        )}
      </header>

      {notice && (
        <p className="border-b border-success-200 bg-success-50 px-5 py-2.5 text-xs font-medium text-success-800">
          {notice}
        </p>
      )}
      {error && (
        <p className="border-b border-danger-200 bg-danger-50 px-5 py-2.5 text-xs font-medium text-jne-red">{error}</p>
      )}

      {requests.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-zinc-500">
          {history ? "Belum ada edit tim internal." : "Tidak ada edit yang menunggu persetujuan."}
        </p>
      ) : (
        <ul className="divide-y divide-jne-border/60">
          {requests.map((req) => (
            <li key={req.id} className="px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_CLASS[req.status]}`}>
                  {STATUS_LABEL[req.status]}
                </span>
                {!scoped && (
                  <Link
                    href={staffUrl(`/registrations/${req.vendor_id}`)}
                    className="min-w-0 truncate text-sm font-semibold text-jne-navy hover:underline"
                  >
                    {req.registration_no} · {req.vendor_name}
                  </Link>
                )}
                <span className="ml-auto text-[11px] text-zinc-400">
                  Diajukan <span className="font-semibold text-zinc-500">{req.requested_by}</span>
                  {req.requested_role_label ? ` (${req.requested_role_label})` : ""} · {waktu(req.created_at)}
                </span>
              </div>

              <ul className="mt-2.5 divide-y divide-jne-border/40 overflow-hidden rounded-lg border border-jne-border">
                {req.changes.map((f) => {
                  // Berkas yang ikut edit kolom: bisa dibuka seperti usulan ganti dokumen.
                  const ikut = req.documents?.find((d) => (d.key || `document.${d.document_id}`) === f.field_key);
                  const berkas = req.kind === "document" || Boolean(ikut);
                  const tautan = ikut?.stored_name || (req.kind === "document" ? req.stored_name : "");
                  return (
                    <li key={f.field_key} className="bg-warning-50/30 px-3 py-2">
                      <span className="text-[11px] font-bold text-jne-navy">{f.label}</span>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded bg-white px-1.5 py-0.5 text-zinc-500 line-through decoration-zinc-300">
                          {isPhoneField(f.field_key, f.label) && f.old_value ? (
                            <MaskedNumber value={f.old_value} />
                          ) : (
                            displayCountry(f.label, f.old_value) || "(kosong)"
                          )}
                        </span>
                        <span className="text-zinc-300">→</span>
                        <span className="rounded bg-success-50 px-1.5 py-0.5 font-medium text-success-800">
                          {berkas ? (
                            `berkas baru: ${f.new_value}`
                          ) : isPhoneField(f.field_key, f.label) && f.new_value ? (
                            <MaskedNumber value={f.new_value} />
                          ) : (
                            displayCountry(f.label, f.new_value) || "(kosong)"
                          )}
                        </span>
                        {tautan && (
                          <a
                            href={staffFileUrl(tautan)}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-jne-red hover:underline"
                          >
                            Lihat berkas
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {req.status !== "pending" && (
                <p className="mt-2 text-[11px] text-zinc-500">
                  {STATUS_LABEL[req.status]} oleh <span className="font-semibold">{req.decided_by}</span> ·{" "}
                  {waktu(req.decided_at)}
                  {req.decision_note && <> — “{req.decision_note}”</>}
                </p>
              )}

              {req.can_decide && req.status === "pending" && (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                  <label className="min-w-0 flex-1">
                    <span className="mb-1 block text-[11px] font-semibold text-zinc-500">
                      Catatan (wajib bila menolak)
                    </span>
                    <input
                      className="w-full rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
                      value={notes[req.id] ?? ""}
                      onChange={(e) => setNotes((s) => ({ ...s, [req.id]: e.target.value }))}
                      placeholder="mis. Nomor rekening tidak sesuai buku tabungan"
                    />
                  </label>
                  <div className="flex shrink-0 gap-2">
                    <button
                      onClick={() => setConfirm({ req, approve: false })}
                      disabled={busyId === req.id || !(notes[req.id] ?? "").trim()}
                      title={(notes[req.id] ?? "").trim() ? undefined : "Isi alasan penolakan dulu"}
                      className="rounded-lg border border-jne-red/40 px-4 py-2 text-sm font-semibold text-jne-red hover:bg-danger-50 disabled:opacity-50"
                    >
                      Tolak
                    </button>
                    <button
                      onClick={() => setConfirm({ req, approve: true })}
                      disabled={busyId === req.id}
                      className="rounded-lg bg-jne-navy px-4 py-2 text-sm font-bold text-white hover:bg-jne-navy/90 disabled:opacity-50"
                    >
                      {busyId === req.id ? "Menyimpan…" : "Setujui Edit"}
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirm !== null}
        tone={confirm?.approve ? "primary" : "danger"}
        title={confirm?.approve ? "Setujui edit ini?" : "Tolak edit ini?"}
        description={
          confirm?.approve ? (
            <>
              <strong>{confirm?.req.changes.length} data</strong> diperbarui dengan isi usulan{" "}
              {confirm?.req.requested_by}. Persetujuan Anda langsung final — data yang berubah tercatat disetujui
              atas nama Anda tanpa verifikasi ulang, dan suppliernya menerima email pemberitahuan.
            </>
          ) : (
            <>Data registrasi tidak berubah. Pengusulnya menerima email berisi catatan Anda.</>
          )
        }
        confirmLabel={confirm?.approve ? "Setujui Edit" : "Tolak Edit"}
        cancelLabel="Batal"
        busy={busyId !== null}
        onConfirm={() => confirm && decide(confirm.req, confirm.approve)}
        onCancel={() => setConfirm(null)}
      />
    </section>
  );
}
