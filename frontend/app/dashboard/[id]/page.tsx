"use client";

// Halaman detail satu registrasi untuk staf JNE.
// Menggantikan popup review: ringkasan data, panel verifikasi per field,
// dan tombol edit/hapus jadi satu halaman yang bisa dibaca tanpa gulir sempit.

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { RegistrationStatus, STATUS_CLASS, STATUS_LABEL, Vendor, formatRate } from "../../../lib/types";
import { adminFetch, adminJson, clearAdminSession, getAdminToken, isSessionExpired } from "../../../lib/adminAuth";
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
  const [token, setToken] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(getAdminToken() ?? "");
  }, []);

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
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-6 py-3">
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

      <main className="mx-auto mt-6 max-w-5xl px-4">
        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-jne-red">
            {error}
          </div>
        )}

        {/* Ringkasan status */}
        <div className="mb-5 rounded-2xl border border-jne-border bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS_CLASS[status]}`}>
              {STATUS_LABEL[status]}
            </span>
            {data.stages.length > 1 && status === "submitted" && (
              <span className="text-xs text-zinc-500">
                Tahap {Math.min(data.stage + 1, data.stages.length)} dari {data.stages.length} · giliran role{" "}
                <span className="font-semibold text-jne-navy">{data.stage_label}</span>
              </span>
            )}
            {v.submitted_at && <span className="text-xs text-zinc-400">Dikirim {v.submitted_at}</span>}
            {v.reviewed_at && <span className="text-xs text-zinc-400">Diputuskan {v.reviewed_at}</span>}
            {v.owner_email && <span className="text-xs text-zinc-400">Akun: {v.owner_email}</span>}
          </div>
        </div>

        <SummarySection vendor={v} token={token} />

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

// ================= Ringkasan data =================

function SummarySection({ vendor: v, token }: { vendor: Vendor; token: string }) {
  const contacts = v.contacts ?? [];
  const documents = v.documents ?? [];

  return (
    <>
      <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title={`Kontak (${contacts.length || (v.contact_name ? 1 : 0)})`}>
          {contacts.length > 0 ? (
            <ul className="flex flex-col gap-1.5">
              {contacts.map((c, i) => (
                <li key={c.id}>
                  <p className="text-jne-navy">
                    {c.name || "-"}
                    {c.contact_type && <span className="text-zinc-400"> · {c.contact_type}</span>}
                    {i === 0 && (
                      <span className="ml-1 rounded bg-jne-navy/10 px-1 py-0.5 text-[9px] font-bold uppercase text-jne-navy">
                        Utama
                      </span>
                    )}
                  </p>
                  <p className="text-zinc-500">
                    {c.phone || "-"}
                    {c.phone2 ? ` / ${c.phone2}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <>
              <p className="text-jne-navy">
                {v.contact_name || "-"}
                {v.contact_type ? ` · ${v.contact_type}` : ""}
              </p>
              <p className="text-zinc-500">{v.phone || "-"}</p>
            </>
          )}
          <p className="mt-2 border-t border-jne-border/50 pt-1.5 text-zinc-500">
            Email: {v.email || "-"}
            {v.fax ? ` · Fax: ${v.fax}` : ""}
          </p>
          <p className="text-zinc-500">
            {[v.address, v.city, v.province, v.postal_code].filter(Boolean).join(", ") || "-"}
          </p>
        </Card>

        <Card title="Pajak & Bank">
          <p className="text-jne-navy">Nama NPWP: {v.npwp_name || "-"}</p>
          <p className="text-zinc-500">NPWP/NITKU: {v.npwp_nitku || "-"}</p>
          <p className="text-zinc-500">Alamat NPWP: {v.npwp_address || "-"}</p>
          <p className="text-zinc-500">Status PKP: {v.pkp_status || "-"}</p>
          <p className="mt-2 border-t border-jne-border/50 pt-1.5 text-jne-navy">{v.bank_group || "-"}</p>
          <p className="text-zinc-500">Nama Bank: {v.bank_name || "-"}</p>
          <p className="text-zinc-500">
            {v.bank_account_name || "-"} · {v.bank_account_number || "-"}
          </p>
          <p className="text-zinc-500">{v.payment_method || "-"}</p>
        </Card>
      </div>

      <Card title={`Dokumen (${documents.length})`} className="mb-5">
        {documents.length === 0 ? (
          <p className="text-zinc-400">Belum ada dokumen.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {documents.map((d) => (
              <li key={d.id}>
                <a
                  href={`/api/files/${d.stored_name}?token=${encodeURIComponent(token)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-jne-red hover:underline"
                >
                  {d.doc_type}
                </a>
                {d.doc_number && <span className="ml-1 text-zinc-500">· No. {d.doc_number}</span>}
                {d.kode_boq && (
                  <span className="ml-1 rounded bg-jne-red/10 px-1 py-0.5 text-[9px] font-bold uppercase text-jne-red">
                    BOQ {d.kode_boq}
                  </span>
                )}
                {d.valid_from && d.valid_to && (
                  <span className="text-zinc-400">
                    {" "}
                    · valid {d.valid_from} → {d.valid_to}
                  </span>
                )}
                {d.valid_from && !d.valid_to && <span className="text-zinc-400"> · terbit {d.valid_from}</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mb-5 overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
        <h3 className="border-b border-jne-border bg-jne-bg/60 px-5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-jne-navy/70">
          Objek Pajak ({v.mappings.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-white text-zinc-400">
              <tr className="border-b border-jne-border/60">
                <th className="px-4 py-2 font-semibold">Tax Category</th>
                <th className="px-4 py-2 font-semibold">Object Category</th>
                <th className="px-4 py-2 font-semibold">PPh Object Type</th>
                <th className="px-4 py-2 font-semibold">Qualification</th>
                <th className="px-4 py-2 font-semibold">Rate</th>
                <th className="px-4 py-2 font-semibold">PPh</th>
                <th className="px-4 py-2 font-semibold">Kode BOQ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-jne-border/50">
              {v.mappings.map((m) => (
                <tr key={m.id} className="hover:bg-jne-bg/50">
                  <td className="px-4 py-2 text-zinc-600">{m.tax_category}</td>
                  <td className="px-4 py-2 text-zinc-600">{m.object_category}</td>
                  <td className="px-4 py-2 font-medium text-jne-navy">{m.object_type || "-"}</td>
                  <td className="px-4 py-2 text-zinc-500">{m.qualification || "-"}</td>
                  <td className="px-4 py-2 font-bold text-jne-red">{formatRate(m.rate, m.rate_note)}</td>
                  <td className="px-4 py-2 text-zinc-600">{m.pph_category || "-"}</td>
                  <td className="px-4 py-2 text-zinc-500">{m.kode_boq || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function Card({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm ${className}`}>
      <h3 className="border-b border-jne-border bg-jne-bg/60 px-5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-jne-navy/70">
        {title}
      </h3>
      <div className="px-5 py-3 text-xs">{children}</div>
    </div>
  );
}
