"use client";

// Audit log — khusus superadmin.
//
// Membaca GET /api/admin/audit (berhalaman, berfilter) dan mengunduh CSV dari
// /api/admin/audit/export dengan filter yang sama. Catatannya tidak bisa diubah
// dari mana pun; layar ini hanya membaca.

import { useCallback, useEffect, useMemo, useState } from "react";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import { apiUrl } from "@/lib/apiBase";

interface AuditRow {
  at: string;
  actor: string;
  actor_kind: string;
  role: string;
  ip: string;
  user_agent: string;
  action: string;
  label: string;
  method: string;
  route: string;
  target_type: string;
  target_id: string;
  status: number;
  outcome: "ok" | "fail";
  detail: Record<string, string> | null;
}

interface AuditPage {
  rows: AuditRow[];
  total: number;
  page: number;
  size: number;
  actions: { action: string; label: string }[];
}

interface Filters {
  from: string;
  to: string;
  actor: string;
  action: string;
  outcome: string;
  target_id: string;
}

const KOSONG: Filters = { from: "", to: "", actor: "", action: "", outcome: "", target_id: "" };

const JENIS: Record<string, string> = { staff: "Staf", vendor: "Supplier", anon: "Belum masuk", system: "Sistem" };

const TARGET: Record<string, string> = {
  vendor: "Registrasi",
  edit_request: "Ajuan ubah data",
  staff_user: "Akun staf",
  pph: "Tarif PPh",
  provision: "Sertifikat khusus",
  document: "Dokumen",
};

function queryOf(f: Filters, page?: number): string {
  const q = new URLSearchParams();
  (Object.keys(f) as (keyof Filters)[]).forEach((k) => {
    if (f[k].trim()) q.set(k, f[k].trim());
  });
  if (f.target_id.trim()) q.set("target_type", "vendor");
  if (page) q.set("page", String(page));
  return q.toString();
}

function waktu(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function AuditPanel({ onExpired }: { onExpired: () => void }) {
  const [draft, setDraft] = useState<Filters>(KOSONG);
  const [applied, setApplied] = useState<Filters>(KOSONG);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AuditPage | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await adminJson<AuditPage>(`/api/admin/audit?${queryOf(applied, page)}`));
    } catch (e) {
      if (isSessionExpired(e)) {
        onExpired();
        return;
      }
      setError(e instanceof Error ? e.message : "Gagal memuat audit log");
    } finally {
      setLoading(false);
    }
  }, [applied, page, onExpired]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const actions = useMemo(
    () => [...(data?.actions ?? [])].sort((a, b) => a.label.localeCompare(b.label, "id")),
    [data?.actions],
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  const set = (patch: Partial<Filters>) => setDraft((d) => ({ ...d, ...patch }));

  const terapkan = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setOpen(null);
    setApplied(draft);
  };

  const input =
    "w-full rounded-lg border border-jne-border bg-white px-3 py-2 text-xs text-zinc-800 focus:border-jne-navy focus:outline-none focus:ring-2 focus:ring-jne-navy/15";

  return (
    <section className="overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
      <header className="border-b border-jne-border px-5 py-4">
        <h2 className="text-sm font-bold text-jne-navy">Audit Log</h2>
        <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
          Siapa melakukan apa, kapan, dan dari mana — login, perubahan data, keputusan verifikasi, export, dan
          dokumen yang dibuka. Catatan tidak bisa diubah atau dihapus, dan dibersihkan otomatis setelah masa simpannya.
        </p>
      </header>

      <form onSubmit={terapkan} className="grid grid-cols-2 gap-2 border-b border-jne-border bg-jne-bg/40 px-5 py-3 sm:grid-cols-3 lg:grid-cols-6">
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold text-zinc-500">Dari</span>
          <input type="date" value={draft.from} onChange={(e) => set({ from: e.target.value })} className={input} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold text-zinc-500">Sampai</span>
          <input type="date" value={draft.to} onChange={(e) => set({ to: e.target.value })} className={input} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold text-zinc-500">Pelaku</span>
          <input value={draft.actor} onChange={(e) => set({ actor: e.target.value })} placeholder="username / email" className={input} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold text-zinc-500">Aksi</span>
          <select value={draft.action} onChange={(e) => set({ action: e.target.value })} className={input}>
            <option value="">Semua aksi</option>
            {actions.map((a) => (
              <option key={a.action} value={a.action}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold text-zinc-500">Hasil</span>
          <select value={draft.outcome} onChange={(e) => set({ outcome: e.target.value })} className={input}>
            <option value="">Semua</option>
            <option value="ok">Berhasil</option>
            <option value="fail">Gagal / ditolak</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold text-zinc-500">ID registrasi</span>
          <input value={draft.target_id} onChange={(e) => set({ target_id: e.target.value })} placeholder="mis. 12" className={input} />
        </label>
        <div className="col-span-2 flex flex-wrap items-center justify-end gap-2 sm:col-span-3 lg:col-span-6">
          <button
            type="button"
            onClick={() => {
              setDraft(KOSONG);
              setApplied(KOSONG);
              setPage(1);
            }}
            className="rounded-lg border border-jne-border bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-600 hover:bg-jne-bg"
          >
            Reset
          </button>
          <a
            href={apiUrl(`/api/admin/audit/export?${queryOf(applied)}`)}
            className="rounded-lg border border-jne-navy/25 bg-white px-3 py-1.5 text-[11px] font-bold text-jne-navy hover:border-jne-navy hover:bg-jne-bg"
          >
            Export CSV
          </a>
          <button type="submit" className="rounded-lg bg-jne-navy px-4 py-1.5 text-[11px] font-bold text-white hover:bg-jne-navy/90">
            Terapkan
          </button>
        </div>
      </form>

      {error && <p className="px-5 py-3 text-xs font-semibold text-jne-red">{error}</p>}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead className="bg-jne-bg/60 text-[10px] font-bold uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="px-4 py-2.5">Waktu</th>
              <th className="px-4 py-2.5">Pelaku</th>
              <th className="px-4 py-2.5">Aksi</th>
              <th className="px-4 py-2.5">Target</th>
              <th className="px-4 py-2.5">IP</th>
              <th className="px-4 py-2.5">Hasil</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-jne-border">
            {data?.rows.map((r, i) => (
              <Row key={`${r.at}-${i}`} r={r} open={open === i} onToggle={() => setOpen(open === i ? null : i)} />
            ))}
            {data && data.rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-zinc-400">
                  Tidak ada catatan untuk filter ini.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <footer className="flex items-center justify-between border-t border-jne-border px-5 py-3 text-[11px] text-zinc-500">
        <span>{loading ? "Memuat…" : data ? `${data.total.toLocaleString("id-ID")} catatan` : ""}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => p - 1)}
            className="rounded-lg border border-jne-border px-2.5 py-1 font-semibold disabled:opacity-40"
          >
            ‹ Sebelumnya
          </button>
          <span>
            Halaman {page} / {pages}
          </span>
          <button
            type="button"
            disabled={page >= pages || loading}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-lg border border-jne-border px-2.5 py-1 font-semibold disabled:opacity-40"
          >
            Berikutnya ›
          </button>
        </div>
      </footer>
    </section>
  );
}

function Row({ r, open, onToggle }: { r: AuditRow; open: boolean; onToggle: () => void }) {
  const detail = Object.entries(r.detail ?? {});
  return (
    <>
      <tr className="cursor-pointer align-top hover:bg-jne-bg/50" onClick={onToggle}>
        <td className="whitespace-nowrap px-4 py-2.5 text-zinc-600">{waktu(r.at)}</td>
        <td className="px-4 py-2.5">
          <p className="font-semibold text-jne-navy">{r.actor || "—"}</p>
          <p className="text-[10px] text-zinc-400">
            {JENIS[r.actor_kind] ?? r.actor_kind}
            {r.role ? ` · ${r.role}` : ""}
          </p>
        </td>
        <td className="px-4 py-2.5 text-zinc-800">{r.label}</td>
        <td className="px-4 py-2.5 text-zinc-600">
          {r.target_type ? `${TARGET[r.target_type] ?? r.target_type} ${r.target_id ? `#${r.target_id}` : ""}` : "—"}
        </td>
        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-zinc-500">{r.ip || "—"}</td>
        <td className="px-4 py-2.5">
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              r.outcome === "ok" ? "bg-success-50 text-success-700" : "bg-danger-50 text-jne-red"
            }`}
          >
            {r.outcome === "ok" ? "Berhasil" : `Gagal${r.status ? ` · ${r.status}` : ""}`}
          </span>
        </td>
      </tr>
      {open && (
        <tr className="bg-jne-bg/40">
          <td colSpan={6} className="px-4 py-3 text-[11px] text-zinc-600">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
              <Item k="Kode aksi" v={r.action} />
              <Item k="Rute" v={`${r.method} ${r.route}`} />
              <Item k="Status HTTP" v={String(r.status || "—")} />
              <Item k="User agent" v={r.user_agent || "—"} />
              {detail.map(([k, v]) => (
                <Item key={k} k={k} v={v} />
              ))}
            </dl>
          </td>
        </tr>
      )}
    </>
  );
}

function Item({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex min-w-0 gap-2">
      <dt className="shrink-0 font-semibold text-zinc-500">{k}</dt>
      <dd className="min-w-0 break-all">{v}</dd>
    </div>
  );
}
