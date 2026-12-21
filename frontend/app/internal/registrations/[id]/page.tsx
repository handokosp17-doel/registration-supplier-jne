"use client";

// Halaman detail satu registrasi untuk staf JNE.
//
// Data registrasi ditampilkan HANYA SEKALI, di dalam panel verifikasi — dulu
// halaman ini punya kartu ringkasan di atas yang isinya sama, sehingga reviewer
// membaca data dua kali dan bingung mana yang harus dicentang.

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { DISPLAY_STATUS_CLASS, DISPLAY_STATUS_LABEL, RegistrationStatus, displayStatusOf } from "@/lib/types";
import { adminJson, clearAdminSession, isSessionExpired } from "@/lib/adminAuth";
import { staffUrl } from "@/lib/staffPath";
import { ReviewResponse } from "./reviewTypes";
import ReviewPanel from "./ReviewPanel";
import StaffDocumentsCard from "./StaffDocumentsCard";
import ValidityCard from "./ValidityCard";
import RelationshipCard from "./RelationshipCard";
import PaymentTermsCard from "./PaymentTermsCard";
import EditRequestsPanel from "../../EditRequestsPanel";
import CorrectionRequestsPanel from "../../CorrectionRequestsPanel";
import ChangeHistory from "@/components/ChangeHistory";
import { taxObjectGroup } from "@/lib/taxObjects";

export default function VendorDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [data, setData] = useState<ReviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Dinaikkan tiap pemuatan ulang agar riwayat ikut menyegarkan diri.
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    adminJson<ReviewResponse>(`/api/vendors/${id}/review`)
      .then((d) => {
        setData(d);
        setError("");
        setReloadKey((k) => k + 1);
      })
      .catch((e: Error) => {
        if (isSessionExpired(e)) {
          void clearAdminSession().finally(() => router.replace(staffUrl("/login?expired=1")));
          return;
        }
        setError(e.message);
      })
      .finally(() => setLoading(false));
  }, [id, router]);

  const onSessionExpired = useCallback(() => {
    void clearAdminSession().finally(() => router.replace(staffUrl("/login?expired=1")));
  }, [router]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);


  if (loading && !data) return <CenterMessage text="Memuat…" />;
  if (!data) return <CenterMessage text={error || "Registrasi tidak ditemukan"} showBack />;

  const v = data.vendor;
  const status = (v.status ?? "submitted") as RegistrationStatus;
  // Lencana memakai status TAMPILAN; sisa halaman ini menilai alur verifikasi
  // dan tetap memakai status tersimpan.
  const shownStatus = displayStatusOf(v);

  // Jenis transaksi, dirangkum dari objek pajak yang dipilih supplier —
  // Barang, Jasa, atau Penghasilan Lain. Sumbernya sama dengan kolom di
  // dashboard, jadi keduanya tidak bisa berbeda.
  const jenisTransaksi = Array.from(
    new Set((v.mappings ?? []).map((m) => taxObjectGroup(m.object_category)))
  );

  return (
    <div className="min-h-screen bg-jne-bg pb-20">
      <header className="sticky top-0 z-40 bg-white shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-9 w-auto shrink-0 sm:h-11" />
            <div className="hidden min-w-0 sm:block h-8 w-px bg-jne-border" />
            <div className="hidden min-w-0 sm:block">
              <h1 className="truncate text-sm font-bold text-jne-navy">{v.vendor_name}</h1>
              <p className="font-mono text-[11px] text-zinc-400">{v.registration_no}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href={staffUrl()}
              className="rounded-lg bg-jne-navy px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-jne-navy/90"
            >
              ← Dashboard
            </Link>
          </div>
        </div>
        <div className="jne-accent-line" />
      </header>

      <main className="mx-auto mt-6 max-w-6xl px-4">
        {error && (
          <div className="mb-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-medium text-jne-red">
            {error}
          </div>
        )}

        {/* Vendor hasil impor / input tim internal tidak punya alur
            verifikasi: ia lahir berstatus disetujui, dan tidak ada supplier
            yang bisa diminta memperbaiki apa pun. Seluruh perangkat verifikasi
            di bawah — lencana bagian terkunci, panel Setuju/Tolak, permintaan
            ubah data — diganti satu panel data master yang bisa dikoreksi
            langsung. */}
        {/* Kepala: identitas registrasi + jejak waktunya */}
        <div className="mb-5 rounded-2xl border border-jne-border bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-jne-red">{v.registration_no}</span>
                <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${DISPLAY_STATUS_CLASS[shownStatus]}`}>
                  {DISPLAY_STATUS_LABEL[shownStatus]}
                </span>
                {v.imported_by && (
                  <span className="rounded-full bg-info-100 px-2.5 py-1 text-[11px] font-bold text-info-700">
                    Input tim internal
                  </span>
                )}
                {/* Jumlah bagian yang sudah dikunci berlaku untuk registrasi
                    mana pun, termasuk yang diketik tim internal: sejak
                    keduanya melewati antrean verifikasi yang sama, angkanya
                    menjawab pertanyaan yang sama. */}
                {data.role_count > 1 && status === "submitted" && (
                  <span className="rounded-full bg-jne-bg px-2.5 py-1 text-[11px] font-semibold text-zinc-500">
                    {data.completed}/{data.role_count} bagian dikunci
                  </span>
                )}
                {v.revision > 0 && (
                  <span
                    className="rounded-full bg-warning-100 px-2.5 py-1 text-[11px] font-bold text-warning-800"
                    title="Registrasi ini pernah dikembalikan ke supplier untuk diperbaiki"
                  >
                    Perbaikan ke-{v.revision}
                  </span>
                )}
              </div>
              <h2 className="mt-1.5 text-lg font-bold text-jne-navy">{v.vendor_name}</h2>
              {/* Siapa yang memasukkan data ini, dan kapan.
                  Untuk vendor impor inilah satu-satunya jejak asal-usul yang
                  ada — tidak ada akun supplier, tidak ada tanggal kirim, tidak
                  ada tanda tangan tim. Tanpa baris ini, pertanyaan "ini dari
                  mana?" tidak punya jawaban di halaman mana pun. */}
              {v.imported_by && (
                <p className="mt-0.5 text-xs font-medium text-info-700">
                  Diimpor oleh {v.imported_by}
                  {v.imported_at ? " · " + v.imported_at : ""}
                </p>
              )}
              <p className="text-xs text-zinc-400">
                {/* Ringkasan eksekutif: Corporate · Badan · Jasa.
                    Tiga hal yang menentukan perlakuan pajaknya — bentuk
                    usahanya, subjek pajaknya, dan jenis transaksinya. Status
                    PKP dulu menempati posisi ketiga; ia penting, tetapi sudah
                    tampil sebagai fieldnya sendiri di panel verifikasi, dan
                    tidak menjawab "vendor ini untuk pengadaan apa". */}
                {[v.record_type, v.vendor_tax_category, ...jenisTransaksi].filter(Boolean).join(" · ") || "-"}
              </p>
            </div>

            <dl className="grid w-full grid-cols-1 gap-x-6 gap-y-1 text-xs xs:grid-cols-2 sm:w-auto sm:grid-cols-2">
              <Meta label="Akun supplier" value={v.owner_email || "—"} />
              <Meta label="Dikirim" value={v.submitted_at || "—"} />
              <Meta label="Diputuskan" value={v.reviewed_at || "—"} />
              <Meta label="Dibuat" value={v.created_at} />
            </dl>
          </div>

          {/* <SystemFields data={data} /> */}
        </div>

        {/* Masa berlaku hanya berarti untuk data yang sudah dinyatakan benar,
            jadi kartunya baru muncul setelah registrasi disetujui. Sebelum itu
            pertanyaannya masih "datanya benar atau tidak", bukan "dipakai
            sampai kapan". */}
        {status === "approved" && (
          <RelationshipCard
            vendorId={v.id}
            vendorName={v.vendor_name}
            value={v.business_relationship}
            permissions={data.my_permissions ?? []}
            onSaved={load}
            onSessionExpired={onSessionExpired}
          />
        )}

        {/* Payment Terms tampil di status apa pun (vendor tidak mengisinya),
            tetapi baru bisa diubah setelah registrasi disetujui penuh. */}
        <PaymentTermsCard
          vendorId={v.id}
          value={v.payment_terms}
          approved={status === "approved"}
          permissions={data.my_permissions ?? []}
          onSaved={load}
          onSessionExpired={onSessionExpired}
        />

        {status === "approved" && (
          <ValidityCard
            vendorId={v.id}
            vendorName={v.vendor_name}
            validUntil={v.valid_until}
            setBy={v.validity_set_by}
            setAt={v.validity_set_at}
            permissions={data.my_permissions ?? []}
            onSaved={load}
            onSessionExpired={onSessionExpired}
          />
        )}

        {/* Permintaan ubah diletakkan SEBELUM panel verifikasi.
            Menyetujuinya mengubah data yang akan diperiksa, jadi memeriksa
            dulu lalu menyetujui perubahan berarti memeriksa data yang sudah
            kedaluwarsa. */}
        <EditRequestsPanel vendorId={v.id} onSessionExpired={onSessionExpired} onDecided={load} />
        {/* Edit tim internal yang menunggu superadmin — muncul hanya bila ada. */}
        <CorrectionRequestsPanel vendorId={v.id} onSessionExpired={onSessionExpired} onDecided={load} />
        {/* Saat dokumen wajib vendor input internal belum lengkap, taruh kartu
            Dokumen Vendor tepat di atas panel verifikasi supaya Procurement
            langsung melihat unggahan yang kurang dan Tax/Treasury langsung
            tahu mengapa verifikasi masih terkunci. */}
        {status === "submitted" && data.docs_pending_upload && (
          <StaffDocumentsCard
            vendorId={v.id}
            importedBy={v.imported_by}
            documents={v.documents ?? []}
            required={data.required_documents ?? []}
            permissions={data.my_permissions ?? []}
            onSaved={load}
            onSessionExpired={onSessionExpired}
          />
        )}

        <ReviewPanel data={data} onDecided={load} onSessionExpired={onSessionExpired} />

        {/* Unggah dokumen oleh tim internal — kartunya menyembunyikan dirinya
            sendiri untuk registrasi yang punya supplier, karena di situ
            dokumennya diunggah suppliernya sendiri. */}
        {!(status === "submitted" && data.docs_pending_upload) && (
          <StaffDocumentsCard
            vendorId={v.id}
            importedBy={v.imported_by}
            documents={v.documents ?? []}
            required={data.required_documents ?? []}
            permissions={data.my_permissions ?? []}
            onSaved={load}
            onSessionExpired={onSessionExpired}
          />
        )}

        {/* Riwayat perubahan diletakkan setelah panel verifikasi, dan dituju
            lewat entri terakhir pada navigasi bagian. Isinya konteks, bukan
            pekerjaan — jadi tidak boleh mendahului data yang harus dicentang. */}
        <div className="mt-5">
          <ChangeHistory
            id="riwayat-perubahan"
            url={`/api/vendors/${id}/history`}
            fetcher={adminJson}
            reloadKey={reloadKey}
          />
        </div>
      </main>


    </div>
  );
}

/**
 * Nilai yang dihitung sistem dari data lain — bukan diisi supplier, jadi tidak
 * ikut ke panel verifikasi. Tetap ditampilkan di sini karena reviewer sering
 * perlu melihatnya sebagai konteks.
 */
// function SystemFields({ data }: { data: ReviewResponse }) {
//   const automatic = data.fields.filter((f) => f.system);
//   if (automatic.length === 0) return null;

//   return (
//     <div className="w-full border-t border-jne-border/60 pt-3">
//       <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
//         Dihitung otomatis oleh sistem
//       </p>
//       <div className="flex flex-wrap gap-x-6 gap-y-2">
//         {automatic.map((f) => (
//           <div key={f.key} className="min-w-0">
//             <p className="text-xs text-zinc-500">
//               {f.label}: <span className="font-semibold text-jne-navy">{f.value}</span>
//             </p>
//             {f.system_note && <p className="text-[11px] text-zinc-400">{f.system_note}</p>}
//           </div>
//         ))}
//       </div>
//     </div>
//   );
// }

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">{label}</dt>
      <dd className="text-zinc-600">{value}</dd>
    </div>
  );
}

function CenterMessage({ text, showBack }: { text: string; showBack?: boolean }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4">
      <div className="rounded-2xl border border-jne-border bg-white p-6 text-center shadow-sm sm:p-8">
        <p className="text-sm text-zinc-500">{text}</p>
        {showBack && (
          <Link href={staffUrl()} className="mt-4 inline-block text-sm font-semibold text-jne-red hover:underline">
            ← Kembali ke Dashboard
          </Link>
        )}
      </div>
    </div>
  );
}
