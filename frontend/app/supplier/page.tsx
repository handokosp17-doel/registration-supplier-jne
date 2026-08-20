"use client";

// /supplier — dashboard supplier: daftar registrasi milik sendiri.
//
// Halaman ini hanya untuk yang sudah masuk. Form masuk/daftar/aktivasi ada di
// URL-nya sendiri (/supplier/login, /supplier/register, /supplier/activate).

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Vendor, RegistrationStatus } from "@/lib/types";
import { clearVendorSession, getVendorProfile, vendorJson, VendorProfile } from "@/lib/vendorAuth";
import { useVendorGuard } from "@/lib/useAuthGuard";
import ChangeHistory from "@/components/ChangeHistory";
import RegistrationTimeline from "./RegistrationTimeline";

export default function SupplierDashboardPage() {
  const router = useRouter();
  const guard = useVendorGuard();
  const [profile, setProfile] = useState<VendorProfile | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProfile(getVendorProfile());
  }, []);

  const logout = useCallback(() => {
    clearVendorSession();
    router.replace("/supplier/login");
  }, [router]);

  if (guard === "checking") return null;
  return <VendorDashboard profile={profile} onLogout={logout} />;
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
              href="/supplier/registrations/new"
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

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-jne-red">{error}</div>
        )}

        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-bold text-jne-navy">
            {items.length > 1 ? "Registrasi Saya" : "Registrasi"}
          </h2>
          <button onClick={load} className="text-xs font-semibold text-zinc-500 hover:text-jne-navy">
            ↻ Refresh
          </button>
        </div>

        {loading ? (
          <p className="rounded-2xl border border-jne-border bg-white px-5 py-10 text-center text-sm text-zinc-400">
            Memuat…
          </p>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-jne-border bg-white px-5 py-12 text-center shadow-sm">
            <p className="text-sm text-zinc-500">Anda belum punya registrasi.</p>
            <Link
              href="/supplier/registrations/new"
              className="mt-3 inline-block rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white hover:bg-jne-red-dark"
            >
              Mulai Registrasi
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {items.map((v) => (
              <RegistrationCard key={v.id} v={v} />
            ))}
          </div>
        )}

        {/* Riwayat seluruh registrasi milik akun ini — satu tombol yang membuka
            daftarnya ke bawah, supaya jejak perubahannya terbaca tanpa membuka
            registrasinya satu per satu. */}
        <div className="mt-4">
          <ChangeHistory url="/api/vendor/history" fetcher={vendorJson} collapsible />
        </div>
      </main>
    </div>
  );
}

/**
 * Satu registrasi sebagai kartu penuh, bukan baris dalam daftar.
 *
 * Satu supplier hanya punya satu registrasi, jadi daftar bergaya tabel terasa
 * kosong. Yang dibutuhkan bukan "berapa banyak", melainkan "sudah sampai mana"
 * — dan itu dijawab linimasa di bawah.
 */
function RegistrationCard({ v }: { v: Vendor }) {
  const status = (v.status ?? "submitted") as RegistrationStatus;
  const pendingRequest = v.edit_request_status === "pending";

  return (
    <section className="overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
      <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <span className="font-mono text-xs font-semibold text-jne-red">
            {v.registration_no || "REG-DRAFT"}
          </span>
          <h3 className="mt-0.5 truncate text-lg font-bold text-jne-navy">{v.vendor_name}</h3>
          <p className="text-xs text-zinc-400">
            {v.vendor_tax_category || "-"} · {v.mappings?.length ?? 0} objek pajak ·{" "}
            {v.documents?.length ?? 0} dokumen
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2">
          {status === "approved" && !pendingRequest && (
            <Link
              href={`/supplier/registrations/${v.id}?ubah=1`}
              className="rounded-lg border border-jne-navy/30 px-4 py-2 text-sm font-semibold text-jne-navy transition-all duration-200 hover:bg-jne-navy/5"
            >
              Ajukan Perubahan
            </Link>
          )}
          <Link
            href={`/supplier/registrations/${v.id}`}
            className={`rounded-lg px-4 py-2 text-sm font-bold transition-all duration-200 ${
              status === "rejected"
                ? "bg-jne-red text-white hover:bg-jne-red-dark"
                : "border border-jne-border text-jne-navy hover:bg-jne-bg"
            }`}
          >
            {status === "rejected" ? "Perbaiki Data" : status === "draft" ? "Lanjutkan" : "Lihat Detail"}
          </Link>
        </div>
      </div>

      <div className="border-t border-jne-border/60 bg-jne-bg/30 px-5 py-4">
        <RegistrationTimeline vendor={v} />
      </div>

      <p className="border-t border-jne-border/60 px-5 py-3 text-xs leading-relaxed text-zinc-600">
        {status === "draft" &&
          "Registrasi ini belum dikirim. Lanjutkan pengisiannya lalu kirim untuk diverifikasi."}
        {status === "submitted" &&
          "Tiga tim JNE memeriksa bagiannya masing-masing secara bersamaan. Anda akan menerima email begitu semuanya selesai."}
        {status === "rejected" &&
          "Ada data yang perlu Anda perbaiki. Buka detail — kolom isiannya sudah tersedia langsung pada data yang bersangkutan."}
        {status === "approved" && pendingRequest &&
          "Permintaan perubahan Anda sedang menunggu keputusan tim Procurement. Data yang sekarang tetap berlaku selama menunggu."}
        {status === "approved" && !pendingRequest &&
          "Data Anda sudah menjadi data master vendor JNE. Bila ada yang perlu diperbarui, ajukan permintaan perubahan."}
      </p>
    </section>
  );
}
