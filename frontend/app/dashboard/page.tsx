"use client";

// Dashboard staf JNE — daftar registrasi.
// Detail dan verifikasi ada di halaman tersendiri: /dashboard/<id>

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RegistrationStatus, STATUS_CLASS, STATUS_LABEL, Vendor } from "../../lib/types";
import { adminJson, clearAdminSession, getAdminToken, isSessionExpired, saveAdminToken } from "../../lib/adminAuth";
import ExportPanel from "./ExportPanel";

export default function DashboardPage() {
  const [signedIn, setSignedIn] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Token hanya ada di client — localStorage tidak tersedia saat SSR.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSignedIn(Boolean(getAdminToken()));
    setReady(true);
  }, []);

  const logout = () => {
    clearAdminSession();
    setSignedIn(false);
  };

  if (!ready) return null;
  if (!signedIn) {
    return (
      <AdminLogin
        onLogin={(token) => {
          saveAdminToken(token);
          setSignedIn(true);
        }}
      />
    );
  }
  return <VendorList onLogout={logout} />;
}

// ================= Login =================

function AdminLogin({ onLogin }: { onLogin: (token: string) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErr("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Login gagal");
      onLogin(d.token);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Login gagal. Pastikan backend berjalan.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="rounded-2xl border border-jne-border bg-white p-8 shadow-md">
          <div className="mb-6 flex flex-col items-center text-center">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-11 w-auto" />
            <h1 className="mt-4 text-lg font-bold text-jne-navy">Login Admin</h1>
            <p className="text-xs text-zinc-400">Dashboard registrasi vendor khusus staf JNE</p>
          </div>

          {err && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-jne-red">
              {err}
            </div>
          )}

          <form onSubmit={submit} className="flex flex-col gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">Username</span>
              <input
                className={inputCls}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoFocus
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">Password</span>
              <input
                type="password"
                className={inputCls}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </label>
            <button
              type="submit"
              disabled={loading || !username || !password}
              className="mt-2 rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow disabled:opacity-50"
            >
              {loading ? "Masuk…" : "Masuk"}
            </button>
          </form>
        </div>
        <p className="mt-4 text-center text-xs text-zinc-400">
          <Link href="/vendor" className="font-semibold text-jne-navy hover:underline">
            ← Portal Supplier
          </Link>
        </p>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";

// ================= Daftar registrasi =================

type StatusFilter = "all" | RegistrationStatus;

function VendorList({ onLogout }: { onLogout: () => void }) {
  const router = useRouter();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const load = useCallback(() => {
    setLoading(true);
    adminJson<Vendor[]>("/api/vendors")
      .then((data) => {
        setVendors(data);
        setError("");
      })
      .catch((e: Error) => {
        if (isSessionExpired(e)) return onLogout();
        setError(e.message);
      })
      .finally(() => setLoading(false));
  }, [onLogout]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  const statusOf = (v: Vendor) => (v.status ?? "submitted") as RegistrationStatus;
  const countBy = (s: RegistrationStatus) => vendors.filter((v) => statusOf(v) === s).length;

  const filtered = vendors.filter((v) => {
    const q = search.toLowerCase();
    const matchSearch =
      v.vendor_name.toLowerCase().includes(q) ||
      v.registration_no.toLowerCase().includes(q) ||
      v.vendor_tax_category.toLowerCase().includes(q);
    return matchSearch && (statusFilter === "all" || statusOf(v) === statusFilter);
  });

  const filterTabs: [StatusFilter, string][] = [
    ["all", `Semua (${vendors.length})`],
    ["submitted", `Menunggu Review (${countBy("submitted")})`],
    ["rejected", `Perlu Perbaikan (${countBy("rejected")})`],
    ["approved", `Disetujui (${countBy("approved")})`],
    ["draft", `Draft (${countBy("draft")})`],
  ];

  return (
    <div className="min-h-screen bg-jne-bg pb-16">
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
          <div className="flex items-center gap-3">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-11 w-auto" />
            <div className="hidden sm:block h-8 w-px bg-jne-border" />
            <div className="hidden sm:block">
              <h1 className="text-sm font-bold text-jne-navy">Dashboard</h1>
              <p className="text-[11px] text-zinc-400">Data registrasi vendor yang masuk</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/vendor"
              className="rounded-lg border border-jne-navy/15 bg-jne-navy/5 px-4 py-2 text-sm font-semibold text-jne-navy transition-all duration-200 hover:bg-jne-navy hover:text-white"
            >
              Portal Supplier
            </Link>
            <button
              onClick={onLogout}
              title="Keluar dari dashboard"
              className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-zinc-500 transition-all duration-200 hover:bg-jne-bg hover:text-jne-navy"
            >
              Logout
            </button>
          </div>
        </div>
        <div className="jne-accent-line" />
      </header>

      <main className="mx-auto mt-6 max-w-6xl px-4">
        <div className="mb-5 grid animate-fade-in grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryCard label="Total Vendor" value={vendors.length} tone="navy" />
          <SummaryCard label="Menunggu Review" value={countBy("submitted")} tone="amber" />
          <SummaryCard label="Perlu Perbaikan" value={countBy("rejected")} tone="red" />
          <SummaryCard label="Disetujui" value={countBy("approved")} tone="emerald" />
        </div>

        <ExportPanel onSessionExpired={onLogout} />

        <div className="mb-4 flex flex-wrap gap-2">
          {filterTabs.map(([key, label]) => (
            <button
              key={key}
              onClick={() => setStatusFilter(key)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                statusFilter === key
                  ? "bg-jne-navy text-white shadow-sm"
                  : "border border-jne-border bg-white text-zinc-500 hover:bg-jne-bg"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mb-4 flex items-center justify-between gap-3">
          <input
            className="w-full max-w-sm rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 shadow-sm transition-all focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20 placeholder:text-zinc-400"
            placeholder="Cari vendor / no. registrasi / kategori…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            onClick={load}
            className="rounded-lg border border-jne-border bg-white px-4 py-2.5 text-sm font-semibold text-jne-navy shadow-sm transition-all duration-200 hover:bg-jne-bg"
          >
            ↻ Refresh
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-jne-red">
            {error}
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-jne-navy text-xs uppercase text-white">
              <tr>
                <th className="px-4 py-3 font-semibold">Reg. No</th>
                <th className="px-4 py-3 font-semibold">Vendor</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Tax Category</th>
                <th className="px-4 py-3 text-center font-semibold">Objek Pajak</th>
                <th className="px-4 py-3 font-semibold">Terdaftar</th>
                <th className="px-4 py-3 font-semibold"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-jne-border/50">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-zinc-400">
                    Memuat…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-zinc-400">
                    Tidak ada registrasi yang cocok dengan filter ini.
                  </td>
                </tr>
              ) : (
                filtered.map((v) => (
                  <VendorRow key={v.id} v={v} onOpen={() => router.push(`/dashboard/${v.id}`)} />
                ))
              )}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}

function SummaryCard({ label, value, tone }: { label: string; value: number; tone: "navy" | "amber" | "red" | "emerald" }) {
  const cls = {
    navy: "text-jne-navy",
    amber: "text-amber-700",
    red: "text-jne-red",
    emerald: "text-emerald-700",
  }[tone];
  return (
    <div className="rounded-2xl border border-jne-border bg-white p-4 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${cls}`}>{value}</p>
    </div>
  );
}

function VendorRow({ v, onOpen }: { v: Vendor; onOpen: () => void }) {
  const status = (v.status ?? "submitted") as RegistrationStatus;

  return (
    <tr className="cursor-pointer transition-colors hover:bg-jne-bg/70" onClick={onOpen}>
      <td className="px-4 py-3 font-mono text-xs font-semibold text-jne-red">{v.registration_no}</td>
      <td className="px-4 py-3">
        <p className="font-semibold text-jne-navy">{v.vendor_name}</p>
        <p className="text-xs text-zinc-400">{v.npwp_nitku || "NPWP belum diisi"}</p>
      </td>
      <td className="px-4 py-3">
        <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_CLASS[status]}`}>
          {STATUS_LABEL[status]}
        </span>
      </td>
      <td className="px-4 py-3">
        <span className="rounded-full bg-jne-bg px-2.5 py-1 text-xs font-semibold text-jne-navy">
          {v.vendor_tax_category || "-"}
        </span>
      </td>
      <td className="px-4 py-3 text-center">
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-bold ${
            v.mappings.length > 1 ? "bg-amber-100 text-amber-800" : "bg-jne-bg text-zinc-600"
          }`}
        >
          {v.mappings.length}
        </span>
      </td>
      <td className="px-4 py-3 text-xs text-zinc-500">{v.created_at}</td>
      <td className="px-4 py-3 text-right">
        <span
          className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
            status === "submitted" ? "bg-jne-red text-white" : "border border-jne-border text-jne-navy"
          }`}
        >
          {status === "submitted" ? "Review →" : "Detail →"}
        </span>
      </td>
    </tr>
  );
}
