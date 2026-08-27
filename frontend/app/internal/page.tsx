"use client";

// /admin — dashboard staf JNE: daftar registrasi yang masuk.
//
// Form masuk ada di /admin/login. Detail dan verifikasi di
// /admin/registrations/<id>.
//
// Kendali tabel sengaja dirampingkan: kartu ringkasan sekaligus menjadi filter
// status, dan sisa kendali (cari, filter tim, export, refresh) berkumpul di satu
// baris tepat di atas tabel. Sebelumnya angka dan filternya terpisah — kartu
// "Menunggu Review: 12" berdiri sendiri, lalu ada tombol "Menunggu Review (12)"
// di bawahnya. Dua elemen, satu maksud.

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  DISPLAY_STATUS_CLASS,
  DISPLAY_STATUS_LABEL,
  DisplayStatus,
  RegistrationStatus,
  TeamStatus,
  Vendor,
  EditRequestSummary,
  displayStatusOf,
} from "@/lib/types";
import { adminJson, clearAdminSession, isSessionExpired } from "@/lib/adminAuth";
import { useAdminGuard } from "@/lib/useAuthGuard";
import { staffUrl } from "@/lib/staffPath";
import { useI18n } from "@/lib/i18n";
import ExportPanel from "./ExportPanel";
import EmailQueuePanel from "./EmailQueuePanel";
import DateRangeFilter, { DateRange, EMPTY_RANGE, inRange } from "./DateRangeFilter";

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

type StatusFilter = "all" | DisplayStatus;

function VendorList({ onLogout }: { onLogout: () => void }) {
  const router = useRouter();
  const { t, tf } = useI18n();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  // "" = semua tim. Selain itu: hanya yang bagian tim tersebut BELUM selesai.
  const [teamFilter, setTeamFilter] = useState("");
  const [range, setRange] = useState<DateRange>(EMPTY_RANGE);

  // Ringkasan permintaan ubah, dihitung server langsung dari tabelnya.
  // Dipakai untuk menyebut nama tim pemutus tanpa menuliskannya di frontend,
  // dan sebagai pembanding terhadap angka yang diturunkan dari daftar.
  const [editSummary, setEditSummary] = useState<EditRequestSummary | null>(null);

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

    adminJson<EditRequestSummary>("/api/edit-requests/summary")
      .then((d) => setEditSummary(d))
      .catch(() => setEditSummary(null));
  }, [onLogout]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  // Status TAMPILAN, bukan status tersimpan: registrasi yang punya permintaan
  // ubah menggantung dihitung terpisah dari yang benar-benar selesai.
  const statusOf = displayStatusOf;
  const countBy = (s: DisplayStatus) => vendors.filter((v) => statusOf(v) === s).length;

  /** Nilai tanggal yang sedang disaring, sesuai kolom pilihan pengguna. */
  const dateOf = (v: Vendor) =>
    range.field === "created_at" ? v.created_at : range.field === "reviewed_at" ? v.reviewed_at : v.submitted_at;

  // Daftar tim diambil dari data supaya ikut menyesuaikan REVIEW_STAGES.
  const teams = vendors[0]?.teams ?? [];

  /** Registrasi masih menunggu tim ini: berstatus submitted dan belum selesai. */
  const waitingFor = (v: Vendor, role: string) =>
    (v.status ?? "submitted") === "submitted" && v.teams?.some((t) => t.role === role && !t.done);

  const waitingCount = (role: string) => vendors.filter((v) => waitingFor(v, role)).length;

  const filtered = vendors.filter((v) => {
    const q = search.toLowerCase();
    const matchSearch =
      v.vendor_name.toLowerCase().includes(q) ||
      v.registration_no.toLowerCase().includes(q) ||
      v.vendor_tax_category.toLowerCase().includes(q);
    const matchStatus = statusFilter === "all" || statusOf(v) === statusFilter;
    const matchTeam = teamFilter === "" || waitingFor(v, teamFilter);
    const matchDate = inRange(dateOf(v), range);
    return matchSearch && matchStatus && matchTeam && matchDate;
  });

  const draftCount = countBy("draft");
  const editPendingCount = countBy("edit_pending");

  /**
   * Keterangan di bawah angka kartu Permintaan Ubah.
   *
   * Nama tim pemutus datang dari server, bukan ditulis di sini: kalau suatu
   * saat kewenangannya pindah, satu konstanta di backend yang berubah dan
   * layar ini ikut benar dengan sendirinya.
   *
   * Bila angka dari server berbeda dengan yang diturunkan dari daftar
   * registrasi, selisihnya ditampilkan apa adanya. Keduanya menghitung hal
   * yang sama; berbeda berarti ada permintaan yang tidak sampai ke daftar, dan
   * itu jauh lebih baik terlihat daripada tersamar menjadi "0".
   */
  const editRequestNote = (() => {
    if (!editSummary) return undefined;
    if (editSummary.pending !== editPendingCount) {
      return tf("{n} tercatat di server — daftar ini belum menampilkannya", {
        n: editSummary.pending,
      });
    }
    if (editSummary.can_decide && editPendingCount > 0) return t("Anda yang memutuskan");
    return tf("menunggu {team}", { team: editSummary.decider });
  })();

  return (
    <div className="min-h-screen bg-jne-bg pb-16">
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Image
              src="/jne-logo.svg"
              alt="JNE Express"
              width={120}
              height={44}
              priority
              className="h-9 w-auto shrink-0 sm:h-11"
            />
            <div className="hidden sm:block h-8 w-px bg-jne-border" />
            <div className="hidden sm:block">
              <h1 className="text-sm font-bold text-jne-navy">{t("Dashboard")}</h1>
              <p className="text-[11px] text-zinc-400">{t("Data registrasi vendor yang masuk")}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onLogout}
              title={t("Keluar dari dashboard")}
              className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-zinc-500 transition-all duration-200 hover:bg-jne-bg hover:text-jne-navy"
            >
              {t("Logout")}
            </button>
          </div>
        </div>
        <div className="jne-accent-line" />
      </header>

      <main className="mx-auto mt-6 max-w-6xl px-4">
        {/* Kartu ringkasan = filter status. Angka dan tombolnya jadi satu benda,
            jadi "12 menunggu review" dan "lihat yang 12 itu" tidak lagi terpisah. */}
        <div className="mb-5 grid animate-fade-in grid-cols-2 gap-3 lg:grid-cols-5">
          <SummaryCard
            label={t("Total Vendor")}
            value={vendors.length}
            tone="navy"
            note={draftCount > 0 ? tf("termasuk {n} draft", { n: draftCount }) : undefined}
            active={statusFilter === "all"}
            onClick={() => setStatusFilter("all")}
          />
          <SummaryCard
            label={t("Menunggu Review")}
            value={countBy("submitted")}
            tone="amber"
            active={statusFilter === "submitted"}
            onClick={() => setStatusFilter("submitted")}
          />
          <SummaryCard
            label={t("Perlu Perbaikan")}
            value={countBy("rejected")}
            tone="red"
            active={statusFilter === "rejected"}
            onClick={() => setStatusFilter("rejected")}
          />
          <SummaryCard
            label={t("Disetujui")}
            value={countBy("approved")}
            tone="emerald"
            active={statusFilter === "approved"}
            onClick={() => setStatusFilter("approved")}
          />
          {/* Permintaan ubah data punya kartunya sendiri, bukan panel bertumpuk
              di atas tabel. Registrasinya tetap "Disetujui" di database — yang
              menunggu adalah usulannya — tapi bagi tim ini keadaan yang berbeda,
              dan keputusannya diambil di halaman registrasi masing-masing. */}
          <SummaryCard
            label={t("Permintaan Ubah")}
            value={countBy("edit_pending")}
            tone="sky"
            note={editRequestNote}
            highlight={Boolean(editSummary?.can_decide && countBy("edit_pending") > 0)}
            active={statusFilter === "edit_pending"}
            onClick={() => setStatusFilter("edit_pending")}
          />
        </div>

        <EmailQueuePanel onSessionExpired={onLogout} />

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-jne-red">
            {error}
          </div>
        )}

        {/* Baris aksi: cari — spacer — filter tim — export — refresh. */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input
            className="min-w-0 flex-1 rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 shadow-sm transition-all focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20 placeholder:text-zinc-400 sm:max-w-sm"
            placeholder={t("Cari vendor / no. registrasi / kategori…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <div className="ml-auto flex items-center gap-2">
            {teams.length > 1 && (
              <TeamFilterMenu
                teams={teams}
                value={teamFilter}
                onChange={setTeamFilter}
                countOf={waitingCount}
              />
            )}

            <DateRangeFilter value={range} onChange={setRange} />

            <ExportPanel onSessionExpired={onLogout} />

            <button
              onClick={load}
              title={t("Muat ulang daftar")}
              className="flex items-center gap-1.5 rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm font-semibold text-jne-navy shadow-sm transition-all duration-200 hover:bg-jne-bg"
            >
              <RefreshIcon spinning={loading} />
              <span className="hidden sm:inline">{t("Refresh")}</span>
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
          {/* Tujuh kolom tidak muat di layar ponsel dengan cara apa pun. Versi
              lama menyiasatinya dengan min-w 900px + geser horizontal, yang
              berarti kolom Status dan tombol Review — dua hal yang paling
              sering dituju — justru selalu berada di luar layar. Di bawah md,
              baris yang sama dirender sebagai kartu. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-jne-navy text-xs uppercase text-white">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t("Reg. No")}</th>
                  <th className="px-4 py-3 font-semibold">{t("Vendor")}</th>
                  <th className="px-4 py-3 font-semibold">{t("Status")}</th>
                  <th className="px-4 py-3 font-semibold">{t("Tax Category")}</th>
                  <th className="px-4 py-3 text-center font-semibold">{t("Objek Pajak")}</th>
                  <th className="px-4 py-3 font-semibold">{t("Terdaftar")}</th>
                  <th className="px-4 py-3 font-semibold"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-jne-border/50">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-zinc-400">
                      {t("Memuat…")}
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-zinc-400">
                      {t("Tidak ada registrasi yang cocok dengan filter ini.")}
                    </td>
                  </tr>
                ) : (
                  filtered.map((v) => (
                    <VendorRow
                      key={v.id}
                      v={v}
                      decider={editSummary?.decider}
                      onOpen={() => router.push(staffUrl(`/registrations/${v.id}`))}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="md:hidden">
            {loading ? (
              <p className="px-4 py-8 text-center text-sm text-zinc-400">{t("Memuat…")}</p>
            ) : filtered.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-zinc-400">
                {t("Tidak ada registrasi yang cocok dengan filter ini.")}
              </p>
            ) : (
              <ul className="divide-y divide-jne-border/50">
                {filtered.map((v) => (
                  <VendorCard
                    key={v.id}
                    v={v}
                    decider={editSummary?.decider}
                    onOpen={() => router.push(staffUrl(`/registrations/${v.id}`))}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

/**
 * Filter tim.
 *
 * Bukan <select> bawaan: menu native digambar oleh sistem operasi, jadi
 * warnanya mengikuti tema OS dan tidak bisa disamakan dengan tombol Export
 * maupun panel di sebelahnya. Satu-satunya cara membuatnya konsisten adalah
 * menggambar menunya sendiri.
 */
function TeamFilterMenu({
  teams,
  value,
  onChange,
  countOf,
}: {
  teams: TeamStatus[];
  value: string;
  onChange: (role: string) => void;
  countOf: (role: string) => number;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const selected = teams.find((x) => x.role === value);
  const label = selected ? selected.role_label : t("Semua Tim");

  const pick = (role: string) => {
    onChange(role);
    setOpen(false);
  };

  const itemCls = (activeItem: boolean) =>
    `flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
      activeItem ? "bg-jne-bg font-bold text-jne-navy" : "font-medium text-zinc-600 hover:bg-jne-bg/60"
    }`;

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title={t("Tampilkan hanya yang bagiannya belum diselesaikan tim ini")}
        aria-expanded={open}
        className={`flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2.5 text-sm font-semibold shadow-sm transition-all duration-200 hover:bg-jne-bg ${
          value ? "border-jne-red text-jne-red" : "border-jne-border text-jne-navy"
        }`}
      >
        <span className="max-w-[9rem] truncate">{label}</span>
        <ChevronIcon open={open} />
      </button>

      {open && (
        <>
          {/* Klik di luar menu menutupnya. */}
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />

          <div className="absolute right-0 top-full z-40 mt-2 w-[min(15rem,calc(100vw-2rem))] rounded-2xl border border-jne-border bg-white p-1.5 shadow-lg">
            <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wide text-zinc-400">
              {t("Menunggu tim")}
            </p>

            <button onClick={() => pick("")} className={itemCls(value === "")}>
              <CheckMark shown={value === ""} />
              {t("Semua Tim")}
            </button>

            {teams.map((t) => (
              <button key={t.role} onClick={() => pick(t.role)} className={itemCls(value === t.role)}>
                <CheckMark shown={value === t.role} />
                <span className="min-w-0 flex-1 truncate">{t.role_label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    countOf(t.role) > 0 ? "bg-amber-100 text-amber-800" : "bg-jne-bg text-zinc-400"
                  }`}
                >
                  {countOf(t.role)}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Ruang centangnya selalu disediakan, supaya label tidak bergeser saat dipilih. */
function CheckMark({ shown }: { shown: boolean }) {
  return (
    <span className="w-3.5 shrink-0 text-jne-red" aria-hidden>
      {shown && (
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
          <path
            fillRule="evenodd"
            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
            clipRule="evenodd"
          />
        </svg>
      )}
    </span>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      className={`h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
      aria-hidden
    >
      <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RefreshIcon({ spinning }: { spinning?: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      className={`h-4 w-4 ${spinning ? "animate-spin" : ""}`}
      aria-hidden
    >
      <path d="M16.5 10a6.5 6.5 0 11-1.9-4.6" strokeLinecap="round" />
      <path d="M16.5 3v3.2h-3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SummaryCard({
  label,
  value,
  tone,
  note,
  highlight,
  active,
  onClick,
}: {
  label: string;
  value: number;
  tone: "navy" | "amber" | "red" | "emerald" | "sky";
  /** Menandai kartu yang menunggu tindakan pembacanya sendiri. */
  highlight?: boolean;
  note?: string;
  active: boolean;
  onClick: () => void;
}) {
  const cls = {
    navy: "text-jne-navy",
    amber: "text-amber-700",
    red: "text-jne-red",
    emerald: "text-emerald-700",
    sky: "text-sky-700",
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-2xl border p-4 text-left shadow-sm transition-all duration-200 hover:border-jne-navy/40 hover:shadow ${
        active
          ? "border-jne-navy bg-white ring-2 ring-jne-navy/15"
          : highlight
            ? "border-sky-300 bg-sky-50/60"
            : "border-jne-border bg-white"
      }`}
    >
      <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${cls}`}>{value}</p>
      {/* Draft tidak punya kartunya sendiri — ia milik supplier yang belum
          mengirim, bukan antrean kerja tim internal. Cukup disebut angkanya. */}
      {note && <p className="mt-0.5 text-[10px] text-zinc-400">{note}</p>}
    </button>
  );
}

/**
 * Ringkasan posisi tiap tim, dijadikan satu tooltip pada lencana status.
 *
 * Sebelumnya tiga lencana tim ikut tercetak di setiap baris, jadi satu kolom
 * memuat empat lencana sekaligus dan tabel terbaca seperti dinding warna.
 * Pertanyaan "siapa yang sudah approve" tetap terjawab — hanya saat ditanya,
 * lewat hover, dan selengkapnya tetap ada di halaman detail.
 */
function teamSummary(
  teams: TeamStatus[],
  status: RegistrationStatus,
  t: (s: string) => string,
  tf: (s: string, v: Record<string, string | number>) => string
): string {
  if (teams.length === 0 || status === "draft") return "";

  // Registrasi lama yang sudah final tapi tak punya jejak sign-off sama sekali:
  // ini data dari sebelum pembagian tim ada.
  const anyDone = teams.some((t) => t.done);
  if (!anyDone && status !== "submitted") return t("Diverifikasi sebelum pembagian tim berlaku");

  return teams
    .map((team) => {
      if (!team.done) return "○ " + tf("{role} — belum diperiksa", { role: team.role_label });
      const who = (team.reviewer || "?") + (team.signed_at ? ` (${team.signed_at})` : "");
      const line = tf("{role} — selesai oleh {who}", { role: team.role_label, who });
      return `${team.has_rejection ? "✕" : "✓"} ${line}${team.has_rejection ? t(", ada penolakan") : ""}`;
    })
    .join("\n");
}

/**
 * Baris yang sama untuk layar sempit.
 *
 * Bukan tabel yang dimampatkan, melainkan susunan lain dari data yang sama:
 * yang paling menentukan (nama vendor dan statusnya) di atas, keterangan
 * pendukung menyusul sebagai satu baris kecil. Nomor registrasi tetap ada
 * karena itulah yang orang sebut saat menelepon.
 */
function VendorCard({ v, onOpen, decider }: { v: Vendor; onOpen: () => void; decider?: string }) {
  const { t, tf } = useI18n();
  const status = displayStatusOf(v);
  const teams = v.teams ?? [];
  // teamSummary menilai posisi verifikasi, jadi ia memakai status TERSIMPAN —
  // permintaan ubah yang menggantung tidak mengubah siapa sudah memeriksa apa.
  // Tooltip lencana. Untuk permintaan ubah, yang perlu diketahui bukan posisi
  // verifikasi melainkan siapa yang harus memutuskan.
  const summary =
    status === "edit_pending" && decider
      ? tf("Menunggu keputusan tim {team}", { team: decider })
      : teamSummary(teams, (v.status ?? "submitted") as RegistrationStatus, t, tf);
  const doneCount = teams.filter((t) => t.done).length;

  return (
    <li>
      <button
        onClick={onOpen}
        className="flex w-full flex-col gap-2 px-4 py-3.5 text-left transition-colors active:bg-jne-bg/70"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-semibold text-jne-navy">{v.vendor_name}</p>
            <p className="mt-0.5 font-mono text-[11px] font-semibold text-jne-red">
              {v.registration_no}
            </p>
          </div>
          <span
            title={summary || undefined}
            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${DISPLAY_STATUS_CLASS[status]}`}
          >
            {t(DISPLAY_STATUS_LABEL[status])}
            {status === "submitted" && teams.length > 0 && (
              <span className="ml-1 font-semibold opacity-70">
                {doneCount}/{teams.length}
              </span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-500">
          <span className="rounded-full bg-jne-bg px-2 py-0.5 font-semibold text-jne-navy">
            {v.vendor_tax_category || "-"}
          </span>
          <span>{tf("{n} objek pajak", { n: v.mappings.length })}</span>
          <span className="text-zinc-300" aria-hidden>
            ·
          </span>
          <span>{v.created_at}</span>
          <span className="ml-auto font-bold text-jne-navy">
            {status === "submitted" ? t("Review") : t("Detail")} →
          </span>
        </div>
      </button>
    </li>
  );
}

function VendorRow({ v, onOpen, decider }: { v: Vendor; onOpen: () => void; decider?: string }) {
  const { t, tf } = useI18n();
  const status = displayStatusOf(v);
  const teams = v.teams ?? [];
  // teamSummary menilai posisi verifikasi, jadi ia memakai status TERSIMPAN —
  // permintaan ubah yang menggantung tidak mengubah siapa sudah memeriksa apa.
  // Tooltip lencana. Untuk permintaan ubah, yang perlu diketahui bukan posisi
  // verifikasi melainkan siapa yang harus memutuskan.
  const summary =
    status === "edit_pending" && decider
      ? tf("Menunggu keputusan tim {team}", { team: decider })
      : teamSummary(teams, (v.status ?? "submitted") as RegistrationStatus, t, tf);
  const doneCount = teams.filter((t) => t.done).length;

  return (
    <tr className="cursor-pointer transition-colors hover:bg-jne-bg/70" onClick={onOpen}>
      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-jne-red">
        {v.registration_no}
      </td>
      <td className="px-4 py-3">
        <p className="font-semibold text-jne-navy">{v.vendor_name}</p>
        <p className="text-xs text-zinc-400">{v.npwp_nitku || t("NPWP belum diisi")}</p>
      </td>
      <td className="whitespace-nowrap px-4 py-3">
        <span
          title={summary || undefined}
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${DISPLAY_STATUS_CLASS[status]}`}
        >
          {t(DISPLAY_STATUS_LABEL[status])}
          {/* Satu angka menggantikan tiga lencana: cukup untuk tahu ada yang
              tertinggal, rinciannya menyusul lewat tooltip. */}
          {status === "submitted" && teams.length > 0 && (
            <span className="font-semibold opacity-70">
              {doneCount}/{teams.length}
            </span>
          )}
        </span>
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
          {status === "submitted" ? t("Review") : t("Detail")}
          <span aria-hidden>→</span>
        </span>
      </td>
    </tr>
  );
}
