"use client";

// /admin — dashboard staf JNE: daftar registrasi yang masuk.
//
// Form masuk ada di /admin/login. Detail dan verifikasi di
// /admin/registrations/<id>.

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { RegistrationStatus, STATUS_CLASS, STATUS_LABEL, TeamStatus, Vendor } from "@/lib/types";
import { adminJson, clearAdminSession, isSessionExpired } from "@/lib/adminAuth";
import { useAdminGuard } from "@/lib/useAuthGuard";
import { staffUrl } from "@/lib/staffPath";
import ExportPanel from "./ExportPanel";
import EditRequestsPanel from "./EditRequestsPanel";

export default function AdminDashboardPage() {
  const router = useRouter();
  const guard = useAdminGuard();

  const logout = useCallback(() => {
    clearAdminSession();
    router.replace(staffUrl("/login"));
  }, [router]);

  if (guard === "checking") return null;
  return <VendorList onLogout={logout} />;
}

// ================= Daftar registrasi =================

type StatusFilter = "all" | RegistrationStatus;

function VendorList({ onLogout }: { onLogout: () => void }) {
  const router = useRouter();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  // "" = semua tim. Selain itu: hanya yang bagian tim tersebut BELUM selesai.
  const [teamFilter, setTeamFilter] = useState("");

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

  // Daftar tim diambil dari data supaya ikut menyesuaikan REVIEW_STAGES.
  const teams = vendors[0]?.teams ?? [];

  /** Registrasi masih menunggu tim ini: berstatus submitted dan belum selesai. */
  const waitingFor = (v: Vendor, role: string) =>
    statusOf(v) === "submitted" && v.teams?.some((t) => t.role === role && !t.done);

  const waitingCount = (role: string) => vendors.filter((v) => waitingFor(v, role)).length;

  const filtered = vendors.filter((v) => {
    const q = search.toLowerCase();
    const matchSearch =
      v.vendor_name.toLowerCase().includes(q) ||
      v.registration_no.toLowerCase().includes(q) ||
      v.vendor_tax_category.toLowerCase().includes(q);
    const matchStatus = statusFilter === "all" || statusOf(v) === statusFilter;
    const matchTeam = teamFilter === "" || waitingFor(v, teamFilter);
    return matchSearch && matchStatus && matchTeam;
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

        <EditRequestsPanel onSessionExpired={onLogout} />

        <ExportPanel onSessionExpired={onLogout} />

        <div className="mb-4 flex flex-wrap gap-2">
          {filterTabs.map(([key, label]) => (
            <button
              key={key}
              onClick={() => setStatusFilter(key)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${statusFilter === key
                  ? "bg-jne-navy text-white shadow-sm"
                  : "border border-jne-border bg-white text-zinc-500 hover:bg-jne-bg"
                }`}
            >
              {label}
            </button>
          ))}
        </div>

        {teams.length > 1 && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
              Menunggu tim
            </span>
            <button
              onClick={() => setTeamFilter("")}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                teamFilter === ""
                  ? "bg-jne-navy text-white shadow-sm"
                  : "border border-jne-border bg-white text-zinc-500 hover:bg-jne-bg"
              }`}
            >
              Semua tim
            </button>
            {teams.map((t) => (
              <button
                key={t.role}
                onClick={() => setTeamFilter(t.role)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                  teamFilter === t.role
                    ? "bg-jne-red text-white shadow-sm"
                    : "border border-jne-border bg-white text-zinc-500 hover:bg-jne-bg"
                }`}
              >
                {t.role_label} ({waitingCount(t.role)})
              </button>
            ))}
          </div>
        )}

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
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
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
                  <VendorRow key={v.id} v={v} onOpen={() => router.push(staffUrl(`/registrations/${v.id}`))} />
                ))
              )}
              </tbody>
            </table>
          </div>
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


/**
 * Ringkasan posisi tiap tim di kolom Status.
 *
 * Tim yang sudah selesai menampilkan username penyelesainya lewat tooltip —
 * pertanyaan "siapa yang sudah approve" paling sering muncul di sini, sebelum
 * orang membuka halaman detail.
 */
function TeamChips({ teams, status }: { teams: TeamStatus[]; status: RegistrationStatus }) {
  if (teams.length === 0 || status === "draft") return null;

  // Registrasi lama yang sudah final tapi tak punya jejak sign-off sama sekali:
  // ini data dari sebelum pembagian tim ada. Menampilkan ketiganya sebagai
  // "belum diperiksa" justru bertentangan dengan status "Disetujui".
  const anyDone = teams.some((t) => t.done);
  if (!anyDone && status !== "submitted") {
    return (
      <p className="mt-1.5 text-[10px] text-zinc-400">Diverifikasi sebelum pembagian tim berlaku</p>
    );
  }

  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {teams.map((t) => {
        const title = t.done
          ? `${t.role_label} — selesai oleh ${t.reviewer || "?"}${t.signed_at ? ` (${t.signed_at})` : ""}` +
            (t.has_rejection ? ", ada penolakan" : "")
          : `${t.role_label} — belum diperiksa`;

        return (
          <span
            key={t.role}
            title={title}
            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
              !t.done
                ? "bg-zinc-100 text-zinc-500"
                : t.has_rejection
                  ? "bg-red-100 text-jne-red"
                  : "bg-emerald-100 text-emerald-800"
            }`}
          >
            {t.done ? (t.has_rejection ? "✕" : "✓") : "○"} {t.role_label}
            {t.done && t.reviewer && (
              <span className="ml-1 font-normal opacity-75">{t.reviewer}</span>
            )}
          </span>
        );
      })}
    </div>
  );
}

function VendorRow({ v, onOpen }: { v: Vendor; onOpen: () => void }) {
  const status = (v.status ?? "submitted") as RegistrationStatus;

  return (
    <tr className="cursor-pointer transition-colors hover:bg-jne-bg/70" onClick={onOpen}>
      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-jne-red">
        {v.registration_no}
      </td>
      <td className="px-4 py-3">
        <p className="font-semibold text-jne-navy">{v.vendor_name}</p>
        <p className="text-xs text-zinc-400">{v.npwp_nitku || "NPWP belum diisi"}</p>
      </td>
      <td className="px-4 py-3">
        <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_CLASS[status]}`}>
          {STATUS_LABEL[status]}
        </span>
        <TeamChips teams={v.teams ?? []} status={status} />
      </td>
      <td className="px-4 py-3">
        <span className="rounded-full bg-jne-bg px-2.5 py-1 text-xs font-semibold text-jne-navy">
          {v.vendor_tax_category || "-"}
        </span>
      </td>
      <td className="px-4 py-3 text-center">
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-bold ${v.mappings.length > 1 ? "bg-amber-100 text-amber-800" : "bg-jne-bg text-zinc-600"
            }`}
        >
          {v.mappings.length}
        </span>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-xs text-zinc-500">{v.created_at}</td>
      {/* w-px + whitespace-nowrap: kolom menyempit seperlunya dan tombolnya
          tidak pernah melipat jadi dua baris. */}
      <td className="w-px whitespace-nowrap px-4 py-3 text-right">
        <span
          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold ${
            status === "submitted"
              ? "bg-jne-red text-white"
              : "border border-jne-border text-jne-navy"
          }`}
        >
          {status === "submitted" ? "Review" : "Detail"}
          <span aria-hidden>→</span>
        </span>
      </td>
    </tr>
  );
}
