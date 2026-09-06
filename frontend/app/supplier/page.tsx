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
import LanguageToggle from "@/components/LanguageToggle";
import { useI18n } from "@/lib/i18n";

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

  const { t } = useI18n();

  return (
    <div className="min-h-screen bg-jne-bg pb-16">
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-9 w-auto shrink-0 sm:h-11" />
            <div className="hidden sm:block h-8 w-px bg-jne-border" />
            <div className="hidden sm:block">
              <h1 className="text-sm font-bold text-jne-navy">{t("Portal Supplier")}</h1>
              <p className="text-[11px] text-zinc-400">{profile?.email || t("Registrasi & status verifikasi")}</p>
            </div>
          </div>
          {/* Tidak ada tombol "registrasi baru" di sini.
              Satu akun hanya punya satu registrasi, jadi tombolnya hanya masuk
              akal saat belum ada satu pun — dan di keadaan itu ia sudah berdiri
              di tengah halaman, tempat mata jatuh lebih dulu. */}
          <div className="flex items-center gap-2">
            <LanguageToggle />
            <button
              onClick={onLogout}
              className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-zinc-500 transition-all duration-200 hover:bg-jne-bg hover:text-jne-navy"
            >
              {t("Keluar")}
            </button>
          </div>
        </div>
        <div className="jne-accent-line" />
      </header>

      <main className="mx-auto mt-6 max-w-5xl px-4">
        {profile?.name && (
          <p className="mb-4 text-sm text-zinc-500">
            {t("Halo,")} <span className="font-semibold text-jne-navy">{profile.name}</span>.
          </p>
        )}

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-jne-red">{error}</div>
        )}

        <div className="mb-2 flex items-center justify-between">
          {/* Selalu tunggal. Judul jamak dulu muncul saat satu akun punya lebih
              dari satu registrasi; sejak satu akun = satu registrasi, keadaan
              itu hanya mungkin pada data lama, dan judulnya tidak perlu ikut
              merawat kemungkinan yang sudah ditutup. */}
          <h2 className="text-sm font-bold text-jne-navy">{t("Registrasi")}</h2>
          <button onClick={load} className="text-xs font-semibold text-zinc-500 hover:text-jne-navy">
            ↻ {t("Refresh")}
          </button>
        </div>

        {loading ? (
          <p className="rounded-2xl border border-jne-border bg-white px-5 py-10 text-center text-sm text-zinc-400">
            {t("Memuat…")}
          </p>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-jne-border bg-white px-5 py-12 text-center shadow-sm">
            <p className="text-sm text-zinc-500">{t("Anda belum punya registrasi.")}</p>
            <Link
              href="/supplier/registrations/new"
              className="mt-3 inline-block rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white hover:bg-jne-red-dark"
            >
              {t("Mulai Registrasi")}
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
  const { t, tf } = useI18n();
  const status = (v.status ?? "submitted") as RegistrationStatus;
  const pendingRequest = v.edit_request_status === "pending";

  const statusIcons: Record<string, React.ReactNode> = {
    draft: (
      <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 shrink-0 text-amber-600">
        <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
      </svg>
    ),
    submitted: (
      <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 shrink-0 text-sky-600">
        <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm.75-13a.75.75 0 00-1.5 0v5c0 .414.336.75.75.75h4a.75.75 0 000-1.5h-3.25V5z" clipRule="evenodd" />
      </svg>
    ),
    rejected: (
      <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 shrink-0 text-red-600">
        <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.168 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
      </svg>
    ),
    approved_pending: (
      <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 shrink-0 text-amber-600">
        <path fillRule="evenodd" d="M15.312 11.424a5.5 5.5 0 01-9.201 2.466l-.312-.311h1.451a.75.75 0 000-1.5H4.5a.75.75 0 00-.75.75v2.75a.75.75 0 001.5 0v-1.018l.21.21a7 7 0 0011.712-3.138.75.75 0 00-1.449-.39zm-1.768-7.259a.75.75 0 00-.451.263A7 7 0 001.342 7.773a.75.75 0 001.45.388 5.5 5.5 0 019.2-2.467l.313.311H10.85a.75.75 0 000 1.5h2.75a.75.75 0 00.75-.75V4.005a.75.75 0 00-.806-.84z" clipRule="evenodd" />
      </svg>
    ),
    approved: (
      <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 shrink-0 text-emerald-600">
        <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z" clipRule="evenodd" />
      </svg>
    ),
  };

  const statusConfig = {
    draft: {
      icon: statusIcons.draft,
      message: t("Registrasi ini belum dikirim. Lanjutkan pengisiannya lalu kirim untuk diverifikasi."),
      bg: "bg-amber-50/80 border-amber-200/60",
      text: "text-amber-800",
    },
    submitted: {
      icon: statusIcons.submitted,
      message: t("Tiga tim JNE memeriksa bagiannya masing-masing secara bersamaan. Anda akan menerima email begitu semuanya selesai."),
      bg: "bg-sky-50/80 border-sky-200/60",
      text: "text-sky-800",
    },
    rejected: {
      icon: statusIcons.rejected,
      message: t("Ada data yang perlu Anda perbaiki. Buka detail — kolom isiannya sudah tersedia langsung pada data yang bersangkutan."),
      bg: "bg-red-50/80 border-red-200/60",
      text: "text-red-800",
    },
    approved: {
      icon: pendingRequest ? statusIcons.approved_pending : statusIcons.approved,
      message: pendingRequest
        ? t("Permintaan perubahan Anda sedang menunggu keputusan tim Procurement. Data yang sekarang tetap berlaku selama menunggu.")
        : t("Data Anda sudah menjadi data master vendor JNE. Bila ada yang perlu diperbarui, ajukan permintaan perubahan."),
      bg: pendingRequest ? "bg-amber-50/80 border-amber-200/60" : "bg-emerald-50/80 border-emerald-200/60",
      text: pendingRequest ? "text-amber-800" : "text-emerald-800",
    },
  }[status];

  return (
    <section className="group overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm transition-shadow duration-300 hover:shadow-md">
      {/* Header — gradient navy strip */}
      <div className="relative overflow-hidden bg-gradient-to-r from-jne-navy via-jne-navy-light to-jne-navy px-5 py-3">
        <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23ffffff' fill-opacity='1'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E\")" }} />
        <div className="relative flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 backdrop-blur-sm">
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 text-white/90">
                <path fillRule="evenodd" d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4z" clipRule="evenodd" />
              </svg>
            </span>
            <div className="min-w-0">
              <span className="font-mono text-[11px] font-bold tracking-wider text-white/70">
                {v.registration_no || "REG-DRAFT"}
              </span>
              <h3 className="truncate text-sm font-bold text-white leading-tight">{v.vendor_name}</h3>
            </div>
          </div>
          <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white/80 backdrop-blur-sm">
              {v.vendor_tax_category || "-"}
            </span>
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white/80 backdrop-blur-sm">
              {tf("{n} objek pajak", { n: v.mappings?.length ?? 0 })}
            </span>
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white/80 backdrop-blur-sm">
              {tf("{n} dokumen", { n: v.documents?.length ?? 0 })}
            </span>
          </div>
        </div>
      </div>

      {/* Timeline */}
      <div className="px-5 py-5 sm:px-6 sm:py-5">
        <RegistrationTimeline vendor={v} />
      </div>

      {/* Status message */}
      <div className={`mx-4 mb-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 ${statusConfig.bg}`}>
        <span className="mt-0.5 flex shrink-0">{statusConfig.icon}</span>
        <p className={`flex-1 text-xs leading-relaxed font-medium ${statusConfig.text}`}>
          {statusConfig.message}
        </p>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-jne-border/50 bg-gradient-to-r from-transparent to-jne-bg/30 px-4 py-3 sm:px-5">
        {status === "approved" && !pendingRequest && (
          <Link
            href={`/supplier/registrations/${v.id}?ubah=1`}
            className="rounded-lg border border-jne-navy/20 bg-white px-4 py-2 text-xs font-semibold text-jne-navy shadow-sm transition-all duration-200 hover:border-jne-navy/40 hover:shadow"
          >
            {t("Ajukan Perubahan")}
          </Link>
        )}
        <Link
          href={`/supplier/registrations/${v.id}`}
          className={`rounded-lg px-4 py-2 text-xs font-bold shadow-sm transition-all duration-200 ${
            status === "rejected"
              ? "bg-jne-red text-white hover:bg-jne-red-dark hover:shadow"
              : "bg-jne-navy text-white hover:bg-jne-navy-light hover:shadow"
          }`}
        >
          {status === "rejected" ? t("Perbaiki Data") : status === "draft" ? t("Lanjutkan") : t("Lihat Detail")}
        </Link>
      </div>
    </section>
  );
}
