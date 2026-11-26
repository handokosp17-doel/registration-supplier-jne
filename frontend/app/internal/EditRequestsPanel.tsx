"use client";

// Permintaan ubah data dari supplier yang registrasinya sudah disetujui.
//
// Panel ini tinggal di HALAMAN REGISTRASI, bukan di dashboard. Sebelumnya
// seluruh permintaan dari semua supplier ditumpuk jadi satu daftar panjang di
// atas dashboard, dan tumpukan itu tumbuh terus sementara yang dibutuhkan
// pemutus justru data pembandingnya — yang ada di halaman registrasi. Di
// dashboard, keberadaan permintaan kini cukup diwakili satu status.
//
// Semua staf boleh melihatnya supaya tahu ada perubahan yang sedang berjalan,
// tetapi hanya Procurement yang boleh memutuskan — server memeriksa ulang hal
// yang sama, jadi menyembunyikan tombolnya di sini murni soal kejelasan, bukan
// pengamanan.
//
// Permintaan sudah memuat isi barunya sejak diajukan, jadi keputusannya diambil
// di atas isi yang sebenarnya — bukan sekadar daftar nama data. Menyetujui
// langsung menerapkan perubahan itu, lalu mengembalikan registrasi ke antrean
// verifikasi tim pemilik datanya: ubah rekening diperiksa Finance, ubah NPWP
// diperiksa Tax.

import { useCallback, useEffect, useState } from "react";
import { displayCountry } from "@/lib/countries";
import { EDIT_REQUEST_CLASS, EDIT_REQUEST_LABEL, EditRequest } from "@/lib/types";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import ConfirmDialog from "@/components/ConfirmDialog";
import MaskedNumber, { isPhoneField } from "@/components/MaskedNumber";

interface ListResponse {
  requests: EditRequest[];
  can_decide: boolean;
  decider: string;
}

/** Mengelompokkan usulan per cluster, mempertahankan urutan kedatangannya. */
function groupFields(req: EditRequest) {
  const order: string[] = [];
  const byKey: Record<string, { key: string; reason: string; fields: EditRequest["fields"] }> = {};

  req.fields.forEach((f) => {
    const key = f.group_key || f.field_key;
    if (!byKey[key]) {
      byKey[key] = { key, reason: f.reason, fields: [] };
      order.push(key);
    }
    byKey[key].fields.push(f);
  });

  return order.map((k) => byKey[k]);
}

export default function EditRequestsPanel({
  vendorId,
  onSessionExpired,
  onDecided,
}: {
  /** Membatasi ke satu registrasi. */
  vendorId: number;
  onSessionExpired: () => void;
  /** Dipanggil setelah keputusan tersimpan, supaya halaman induk memuat ulang. */
  onDecided?: () => void;
}) {
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [confirm, setConfirm] = useState<{ req: EditRequest; action: "approve" | "reject" } | null>(null);

  const load = useCallback(() => {
    adminJson<ListResponse>(`/api/edit-requests?status=pending&vendor_id=${vendorId}`)
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e: Error) => {
        if (isSessionExpired(e)) return onSessionExpired();
        setError(e.message);
      });
  }, [vendorId, onSessionExpired]);

  useEffect(load, [load]);

  const decide = async (req: EditRequest, action: "approve" | "reject") => {
    setConfirm(null);
    setBusyId(req.id);
    setError("");
    try {
      const res = await adminJson<{ message?: string }>(`/api/edit-requests/${req.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, note: notes[req.id] ?? "" }),
      });
      setNotice(res.message ?? "Keputusan tersimpan.");
      load();
      onDecided?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan keputusan");
    } finally {
      setBusyId(null);
    }
  };

  const requests = data?.requests ?? [];
  if (requests.length === 0 && !error) return null;

  return (
    <section className="mb-5 overflow-hidden rounded-2xl border border-info-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center gap-2 border-b border-jne-border bg-info-50/60 px-5 py-3">
        <h2 className="text-sm font-bold text-jne-navy">Permintaan Ubah Data</h2>
        <span className="rounded-full bg-info-100 px-2 py-0.5 text-[11px] font-bold text-info-800">
          {requests.length} menunggu
        </span>
        {data && !data.can_decide && (
          <span className="ml-auto text-[11px] text-zinc-500">
            Hanya {data.decider} yang bisa memutuskan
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

      <ul className="divide-y divide-jne-border/60">
        {requests.map((req) => (
          <li key={req.id} className="px-5 py-4">
            {/* Nama vendor dan nomor registrasi tidak diulang di sini —
                keduanya sudah ada di kepala halaman ini. */}
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${EDIT_REQUEST_CLASS[req.status]}`}>
                {EDIT_REQUEST_LABEL[req.status]}
              </span>
              <span className="ml-auto text-[11px] text-zinc-400">Diajukan {req.created_at}</span>
            </div>

            <div className="mt-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-zinc-400">
                Perubahan yang diusulkan ({req.fields.length})
              </p>

              {/* Dikelompokkan per cluster, masing-masing dengan alasannya sendiri.
                  Satu permintaan bisa memuat dua peristiwa yang tidak
                  berhubungan — pindah kantor sekaligus ganti bank — dan satu
                  alasan gabungan membuat keduanya tidak bisa dinilai terpisah. */}
              <div className="mt-1.5 flex flex-col gap-2">
                {groupFields(req).map((g) => (
                  <div key={g.key} className="overflow-hidden rounded-lg border border-jne-border">
                    <p className="border-b border-jne-border bg-jne-bg/60 px-3 py-1.5 text-[11px] leading-relaxed text-zinc-700">
                      <span className="font-semibold">Alasan: </span>
                      {g.reason || "—"}
                    </p>
                    <ul className="divide-y divide-jne-border/40">
                      {g.fields.map((f) => (
                        <li
                          key={f.field_key}
                          className={`px-3 py-2 ${f.requested ? "bg-info-50/50" : "bg-warning-50/50"}`}
                        >
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="text-[11px] font-bold text-jne-navy">{f.label}</span>
                            {!f.requested && (
                              <span className="rounded-full bg-warning-100 px-1.5 py-0.5 text-[10px] font-bold text-warning-900">
                                ikut terkait
                              </span>
                            )}
                          </div>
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
                              {f.new_file_name ? (
                                `berkas baru: ${f.new_file_name}`
                              ) : isPhoneField(f.field_key, f.label) && f.new_value ? (
                                <MaskedNumber value={f.new_value} />
                              ) : (
                                displayCountry(f.label, f.new_value) || "(kosong)"
                              )}
                            </span>
                            {f.new_doc_meta && (
                              <span className="rounded bg-success-50 px-1.5 py-0.5 text-success-800">{f.new_doc_meta}</span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              {req.required_docs && req.required_docs.length > 0 && (
                <p className="mt-2 text-[11px] leading-relaxed text-warning-900">
                  Perubahan ini menyentuh data sensitif. Berkas pendukungnya tidak wajib
                  dilampirkan — bila memang tidak berubah, tidak apa-apa. Bila menurut Anda
                  perlu, mintalah sebelum menyetujui:{" "}
                  <strong>{req.required_docs.join(", ")}</strong>.
                </p>
              )}
            </div>

            {data?.can_decide && (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="min-w-0 flex-1">
                  <span className="mb-1 block text-[11px] font-semibold text-zinc-500">
                    Alasan / catatan <span className="text-jne-red">(wajib bila menolak)</span>
                  </span>
                  {/* Alasannya dibaca supplier di email DAN di tracker
                      permintaan di portalnya, jadi ditulis sebagai kalimat
                      utuh — kolom satu baris mendorong catatan sepotong. */}
                  <textarea
                    rows={2}
                    className="w-full resize-y rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
                    value={notes[req.id] ?? ""}
                    onChange={(e) => setNotes((s) => ({ ...s, [req.id]: e.target.value }))}
                    placeholder="mis. Lampirkan surat keterangan pindah domisili, lalu ajukan lagi"
                  />
                </label>
                <div className="flex shrink-0 gap-2">
                  <button
                    onClick={() => setConfirm({ req, action: "reject" })}
                    disabled={busyId === req.id || !(notes[req.id] ?? "").trim()}
                    title={!(notes[req.id] ?? "").trim() ? "Tulis alasan penolakan dulu" : undefined}
                    className="rounded-lg border border-jne-red/40 px-4 py-2 text-sm font-semibold text-jne-red hover:bg-danger-50 disabled:opacity-50"
                  >
                    Tolak
                  </button>
                  <button
                    onClick={() => setConfirm({ req, action: "approve" })}
                    disabled={busyId === req.id}
                    className="rounded-lg bg-jne-navy px-4 py-2 text-sm font-bold text-white hover:bg-jne-navy/90 disabled:opacity-50"
                  >
                    {busyId === req.id ? "Menyimpan…" : "Setujui Perubahan"}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>

      <ConfirmDialog
        open={confirm !== null}
        tone={confirm?.action === "reject" ? "danger" : "primary"}
        title={confirm?.action === "approve" ? "Setujui permintaan ini?" : "Tolak permintaan ini?"}
        description={
          confirm?.action === "approve" ? (
            <>
              Ini <strong>langkah 1 dari 2</strong>. <strong>{confirm?.req.fields.length} data</strong> akan
              diperbarui dengan isi usulan di atas, lalu registrasi kembali menunggu verifikasi.
              Langkah 2: periksa data bagian Procurement di panel verifikasi di bawah — data milik
              Tax atau Treasury diperiksa tim tersebut.
            </>
          ) : (
            <>
              Supplier melihat alasan ini di email dan di portalnya, dan boleh mengajukan permintaan
              baru kapan saja.
              {confirm && (
                <span className="mt-2 block rounded-lg border border-jne-border bg-jne-bg/60 px-3 py-2 text-xs text-zinc-700">
                  Alasan: “{(notes[confirm.req.id] ?? "").trim()}”
                </span>
              )}
            </>
          )
        }
        highlight={
          confirm?.action === "approve"
            ? "Perubahan berlaku begitu Anda menyetujui. Bila ada data Tax atau Treasury, tim tersebut menerima email untuk meninjaunya."
            : undefined
        }
        confirmLabel={confirm?.action === "approve" ? "Setujui Perubahan" : "Tolak Perubahan"}
        cancelLabel="Batal"
        busy={busyId !== null}
        onConfirm={() => confirm && decide(confirm.req, confirm.action)}
        onCancel={() => setConfirm(null)}
      />
    </section>
  );
}
