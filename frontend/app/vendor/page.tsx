"use client";

// Portal supplier: masuk dengan Google, lalu lihat & kelola registrasi sendiri.

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Vendor, STATUS_LABEL, STATUS_CLASS, RegistrationStatus } from "../../lib/types";
import {
  clearVendorSession,
  getVendorProfile,
  getVendorToken,
  vendorJson,
  VendorProfile,
} from "../../lib/vendorAuth";

export default function VendorPortalPage() {
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<VendorProfile | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setToken(getVendorToken());
    setProfile(getVendorProfile());
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const logout = () => {
    clearVendorSession();
    setToken(null);
    setProfile(null);
  };

  if (!ready) return null;
  if (!token) return <VendorLogin />;
  return <VendorDashboard profile={profile} onLogout={logout} />;
}

// ================= Halaman masuk =================

function VendorLogin() {
  const [configured, setConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/api/auth/google/status")
      .then((r) => r.json())
      .then((d: { configured: boolean }) => setConfigured(d.configured))
      .catch(() => setConfigured(false));
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="rounded-2xl border border-jne-border bg-white p-8 shadow-md">
          <div className="mb-6 flex flex-col items-center text-center">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-11 w-auto" />
            <h1 className="mt-4 text-lg font-bold text-jne-navy">Portal Supplier</h1>
            <p className="mt-1 text-xs text-zinc-400">
              Masuk untuk mendaftar sebagai supplier JNE dan memantau status registrasi Anda.
            </p>
          </div>

          {configured === false && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
              Login Google belum dikonfigurasi di server. Hubungi tim IT JNE.
            </div>
          )}

          <a
            href="/api/auth/google/start"
            aria-disabled={configured === false}
            className={`flex w-full items-center justify-center gap-3 rounded-lg border border-jne-border bg-white px-5 py-3 text-sm font-semibold text-zinc-700 shadow-sm transition-all duration-200 hover:bg-jne-bg hover:shadow ${
              configured === false ? "pointer-events-none opacity-50" : ""
            }`}
          >
            <GoogleIcon />
            Masuk dengan Google
          </a>

          <p className="mt-4 text-center text-[11px] leading-relaxed text-zinc-400">
            Gunakan alamat email perusahaan Anda. Notifikasi hasil verifikasi akan dikirim ke email tersebut.
          </p>
        </div>
        <p className="mt-4 text-center text-xs text-zinc-400">
          Staf JNE?{" "}
          <Link href="/dashboard" className="font-semibold text-jne-navy hover:underline">
            Masuk ke dashboard admin →
          </Link>
        </p>
      </div>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

// ================= Dashboard supplier =================

function VendorDashboard({ profile, onLogout }: { profile: VendorProfile | null; onLogout: () => void }) {
  const [items, setItems] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    vendorJson<Vendor[]>("/api/vendor/registrations")
      .then((data) => {
        setItems(data);
        setError("");
      })
      .catch((e: Error) => {
        if (e.message === "SESSION_EXPIRED") return onLogout();
        setError(e.message);
      })
      .finally(() => setLoading(false));
  }, [onLogout]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  const counts = {
    submitted: items.filter((v) => v.status === "submitted").length,
    approved: items.filter((v) => v.status === "approved").length,
    rejected: items.filter((v) => v.status === "rejected").length,
  };

  return (
    <div className="min-h-screen bg-jne-bg pb-16">
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-3">
          <div className="flex items-center gap-3">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-11 w-auto" />
            <div className="hidden sm:block h-8 w-px bg-jne-border" />
            <div className="hidden sm:block">
              <h1 className="text-sm font-bold text-jne-navy">Portal Supplier</h1>
              <p className="text-[11px] text-zinc-400">{profile?.email || "Registrasi & status verifikasi"}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="rounded-lg bg-jne-red px-4 py-2 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow"
            >
              + Registrasi Baru
            </Link>
            <button
              onClick={onLogout}
              className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-zinc-500 transition-all duration-200 hover:bg-jne-bg hover:text-jne-navy"
            >
              Keluar
            </button>
          </div>
        </div>
        <div className="jne-accent-line" />
      </header>

      <main className="mx-auto mt-6 max-w-5xl px-4">
        {profile?.name && (
          <p className="mb-4 text-sm text-zinc-500">
            Halo, <span className="font-semibold text-jne-navy">{profile.name}</span>.
          </p>
        )}

        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard label="Menunggu Verifikasi" value={counts.submitted} tone="amber" />
          <StatCard label="Perlu Perbaikan" value={counts.rejected} tone="red" />
          <StatCard label="Disetujui" value={counts.approved} tone="emerald" />
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-jne-red">{error}</div>
        )}

        <div className="overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-jne-border px-5 py-3">
            <h2 className="text-sm font-bold text-jne-navy">Registrasi Saya</h2>
            <button onClick={load} className="text-xs font-semibold text-zinc-500 hover:text-jne-navy">
              ↻ Refresh
            </button>
          </div>

          {loading ? (
            <p className="px-5 py-10 text-center text-sm text-zinc-400">Memuat…</p>
          ) : items.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm text-zinc-500">Anda belum punya registrasi.</p>
              <Link
                href="/"
                className="mt-3 inline-block rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white hover:bg-jne-red-dark"
              >
                Mulai Registrasi
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-jne-border/60">
              {items.map((v) => (
                <RegistrationRow key={v.id} v={v} />
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  );
}

function StatCard({ label, value, tone }: { label: string; value: number; tone: "amber" | "red" | "emerald" }) {
  const toneCls = {
    amber: "text-amber-700",
    red: "text-jne-red",
    emerald: "text-emerald-700",
  }[tone];
  return (
    <div className="rounded-2xl border border-jne-border bg-white p-4 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${toneCls}`}>{value}</p>
    </div>
  );
}

function RegistrationRow({ v }: { v: Vendor }) {
  const status = (v.status ?? "submitted") as RegistrationStatus;
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-jne-red">{v.registration_no || "REG-DRAFT"}</span>
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_CLASS[status]}`}>
            {STATUS_LABEL[status]}
          </span>
          {status === "rejected" && !!v.rejected_count && (
            <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-jne-red">
              {v.rejected_count} data perlu diperbaiki
            </span>
          )}
        </div>
        <p className="mt-1 truncate font-semibold text-jne-navy">{v.vendor_name}</p>
        <p className="text-xs text-zinc-400">
          {v.vendor_tax_category || "-"} · {v.mappings?.length ?? 0} objek pajak · {v.documents?.length ?? 0} dokumen
          {v.submitted_at ? ` · dikirim ${v.submitted_at}` : ""}
        </p>
      </div>
      <Link
        href={`/vendor/${v.id}`}
        className={`shrink-0 rounded-lg px-4 py-2 text-sm font-bold transition-all duration-200 ${
          status === "rejected"
            ? "bg-jne-red text-white hover:bg-jne-red-dark"
            : "border border-jne-border text-jne-navy hover:bg-jne-bg"
        }`}
      >
        {status === "rejected" ? "Perbaiki Data" : status === "draft" ? "Lanjutkan" : "Lihat Detail"}
      </Link>
    </li>
  );
}
