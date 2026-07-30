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
import { RegistrationStatus, STATUS_CLASS, STATUS_LABEL } from "../../../lib/types";
import { adminFetch, adminJson, clearAdminSession, isSessionExpired } from "../../../lib/adminAuth";
import { ReviewResponse } from "./reviewTypes";
import EditVendorModal from "./EditVendorModal";
import ReviewPanel from "./ReviewPanel";

export default function VendorDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [data, setData] = useState<ReviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    adminJson<ReviewResponse>(`/api/vendors/${id}/review`)
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e: Error) => {
        if (isSessionExpired(e)) {
          clearAdminSession();
          router.replace("/dashboard");
          return;
        }
        setError(e.message);
      })
      .finally(() => setLoading(false));
  }, [id, router]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  const remove = async () => {
    if (!data) return;
    const v = data.vendor;
    if (
      !window.confirm(
        `Hapus registrasi ${v.registration_no} (${v.vendor_name})?\n` +
          `Objek pajak, kontak, dan dokumen ikut terhapus. Tindakan ini tidak bisa dibatalkan.`
      )
    )
      return;

    try {
      const res = await adminFetch(`/api/vendors/${v.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Gagal menghapus data");
      router.push("/dashboard");
    } catch (e) {
      if (isSessionExpired(e)) return router.replace("/dashboard");
      setError(e instanceof Error ? e.message : "Gagal menghapus data");
    }
  };

  if (loading && !data) return <CenterMessage text="Memuat…" />;
  if (!data) return <CenterMessage text={error || "Registrasi tidak ditemukan"} showBack />;

  const v = data.vendor;
  const status = (v.status ?? "submitted") as RegistrationStatus;

  return (
    <div className="min-h-screen bg-jne-bg pb-20">
      <header className="sticky top-0 z-40 bg-white shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-6 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-11 w-auto" />
            <div className="hidden min-w-0 sm:block h-8 w-px bg-jne-border" />
            <div className="hidden min-w-0 sm:block">
              <h1 className="truncate text-sm font-bold text-jne-navy">{v.vendor_name}</h1>
              <p className="font-mono text-[11px] text-zinc-400">{v.registration_no}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={() => setEditing(true)}
              className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-jne-navy transition-all hover:bg-jne-bg"
            >
              Edit
            </button>
            <button
              onClick={remove}
              className="rounded-lg border border-jne-red/20 px-4 py-2 text-sm font-semibold text-jne-red transition-all hover:bg-jne-red/5"
            >
              Hapus
            </button>
            <Link
              href="/dashboard"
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
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-jne-red">
            {error}
          </div>
        )}

        {/* Kepala: identitas registrasi + jejak waktunya */}
        <div className="mb-5 rounded-2xl border border-jne-border bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-jne-red">{v.registration_no}</span>
                <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_CLASS[status]}`}>
                  {STATUS_LABEL[status]}
                </span>
                {data.role_count > 1 && status === "submitted" && (
                  <span className="rounded-full bg-jne-bg px-2.5 py-1 text-[11px] font-semibold text-zinc-500">
                    {data.completed}/{data.role_count} bagian dikunci
                  </span>
                )}
                {v.revision > 0 && (
                  <span
                    className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800"
                    title="Registrasi ini pernah dikembalikan ke supplier untuk diperbaiki"
                  >
                    Perbaikan ke-{v.revision}
                  </span>
                )}
              </div>
              <h2 className="mt-1.5 text-lg font-bold text-jne-navy">{v.vendor_name}</h2>
              <p className="text-xs text-zinc-400">
                {[v.record_type, v.vendor_tax_category, v.pkp_status].filter(Boolean).join(" · ") || "-"}
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs">
              <Meta label="Akun supplier" value={v.owner_email || "—"} />
              <Meta label="Dikirim" value={v.submitted_at || "—"} />
              <Meta label="Diputuskan" value={v.reviewed_at || "—"} />
              <Meta label="Dibuat" value={v.created_at} />
            </dl>
          </div>
        </div>

        <ReviewPanel data={data} onDecided={load} />
      </main>

      {editing && (
        <EditVendorModal
          vendor={v}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            load();
          }}
        />
      )}
    </div>
  );
}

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
      <div className="rounded-2xl border border-jne-border bg-white p-8 text-center shadow-sm">
        <p className="text-sm text-zinc-500">{text}</p>
        {showBack && (
          <Link href="/dashboard" className="mt-4 inline-block text-sm font-semibold text-jne-red hover:underline">
            ← Kembali ke Dashboard
          </Link>
        )}
      </div>
    </div>
  );
}
