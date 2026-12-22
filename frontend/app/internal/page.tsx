"use client";

// /admin — dashboard staf JNE.
//
// Halaman ini membuka dengan ANTREAN, bukan dengan angka.
//
// Versi sebelumnya menaruh lima kartu statistik dan panel antrean email di
// atas tabel: reviewer harus melewati tiga blok sebelum melihat satu baris
// pekerjaan pun, dan tak satu pun dari ketiganya menjawab "apa yang harus saya
// kerjakan sekarang". Sekarang:
//
//   • satu baris fokus — berapa yang menunggu BAGIAN TIM ANDA, yang tertua
//     sudah menunggu berapa lama, dan satu tombol untuk mulai dari situ;
//   • angka lain (permintaan ubah, perlu perbaikan, selesai) turun jadi
//     keterangan di baris yang sama, tetap bisa diklik sebagai penyaring;
//   • antrean email dan hal-hal administratif pindah ke menu "Sistem" —
//     itu plumbing, bukan pekerjaan harian reviewer;
//   • kolom "Terdaftar" diganti "Aging". Tanggal absolut tidak memberi tahu
//     apa pun soal urgensi; selisih hari memberi tahu semuanya.
//
// Kolom Aging punya dua arti menurut status barisnya — umur antrean untuk yang
// masih diverifikasi, sisa masa berlaku untuk yang sudah disetujui. Alasan
// keduanya ditaruh di satu kolom ada di lib/aging.ts.
//
// Tim yang dipegang pembaca dibaca dari /api/auth/me. Sebelumnya dipilih
// manual dan disimpan di localStorage karena endpoint itu dikira belum ada;
// ternyata ada. Pilihan manual dipertahankan sebagai penyaring — seorang staf
// kadang perlu melihat antrean tim lain — tetapi nilai awalnya sekarang datang
// dari server, bukan dari tebakan penggunanya sendiri.

import { ReactNode, useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DISPLAY_STATUS_CLASS,
  DISPLAY_STATUS_LABEL,
  DisplayStatus,
  TeamStatus,
  Vendor,
  EditRequestSummary,
  StaffIdentity,
  can,
  displayStatusOf,
} from "@/lib/types";
import { adminJson, clearAdminSession, isSessionExpired } from "@/lib/adminAuth";
import { useAdminGuard } from "@/lib/useAuthGuard";
import { staffUrl } from "@/lib/staffPath";
import { useI18n } from "@/lib/i18n";
import { TAX_GROUPS, TaxGroup, taxObjectGroup } from "@/lib/taxObjects";
import { Aging, agingOf, agingRank, formatDateID } from "@/lib/aging";
import ExportPanel from "./ExportPanel";
import CorrectionRequestsPanel from "./CorrectionRequestsPanel";
import DateRangeFilter, { DateRange, EMPTY_RANGE, inRange } from "./DateRangeFilter";
import ValidityDialog from "./ValidityDialog";
import RelationshipDialog, { RelationshipBadge } from "./RelationshipDialog";

/** Tim yang dipegang pembaca layar ini. Lihat catatan di kepala berkas. */
const MY_TEAM_KEY = "jne_my_team";

export default function AdminDashboardPage() {
  const router = useRouter();
  const guard = useAdminGuard();

  const logout = useCallback(() => {
    void clearAdminSession().finally(() => router.replace(staffUrl("/login")));
  }, [router]);

  if (guard === "checking") return null;
  return <VendorList onLogout={logout} />;
}

// ================= Daftar registrasi =================

/** Pandangan yang sedang dibuka. Menggantikan pasangan kartu + filter status. */
type View = "queue" | "mine_done" | "edit" | "edit_internal" | "fix" | "all" | "done";

function VendorList({ onLogout }: { onLogout: () => void }) {
  const router = useRouter();
  const { t, tf } = useI18n();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<View>("queue");
  const [myTeam, setMyTeam] = useState("");
  const [taxFilter, setTaxFilter] = useState("");
  const [range, setRange] = useState<DateRange>(EMPTY_RANGE);
  const [editSummary, setEditSummary] = useState<EditRequestSummary | null>(null);

  // Jam acuan seluruh perhitungan aging.
  //
  // Diambil sekali per pemuatan, bukan dibaca ulang di setiap render. Selain
  // memenuhi aturan react-hooks/purity, ini membuat satu layar konsisten:
  // tanpa acuan tetap, dua baris yang dihitung pada milidetik berbeda bisa
  // melaporkan sisa hari yang berbeda tepat di sekitar tengah malam.
  const [now, setNow] = useState<Date | null>(null);

  // Role pembaca. Hanya Procurement (dan admin penyelia) yang boleh menetapkan
  // masa berlaku; penjaga sesungguhnya tetap di backend.
  const [myRole, setMyRole] = useState("");
  const [me, setMe] = useState<StaffIdentity | null>(null);
  // Registrasi yang sedang dibuka popup masa berlakunya.
  const [aging, setAging] = useState<Vendor | null>(null);
  // Registrasi yang sedang dibuka popup hubungan bisnisnya.
  const [relationship, setRelationship] = useState<Vendor | null>(null);

  // Tim yang dipegang pembaca.
  //
  // Pilihan yang pernah disimpan menang atas jawaban server: seorang staf yang
  // sengaja memilih melihat antrean tim lain tidak boleh dikembalikan paksa ke
  // timnya sendiri setiap kali halaman dimuat. Server hanya mengisi nilai awal
  // bagi yang belum pernah memilih — sebelumnya nilai awal itu kosong, dan
  // dashboard membuka dengan "Semua Tim" bagi setiap orang di hari pertamanya.
  useEffect(() => {
    const saved = window.localStorage.getItem(MY_TEAM_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved) setMyTeam(saved);
    // Satu panggilan untuk dua keperluan: mengisi "Tim Anda" dan menentukan
    // siapa yang boleh menetapkan masa berlaku. Sempat ditulis sebagai dua
    // efek terpisah yang memanggil endpoint yang sama.
    adminJson<StaffIdentity>("/api/auth/me")
      .then((me) => {
        setMyRole(me.role ?? "");
        setMe(me);
        // Tim, bukan role akun: Head Tax bekerja di antrean Tax.
        const team = me.department || (me.role !== "admin" ? me.role : "");
        if (team && !saved) setMyTeam(team);
      })
      .catch(() => {});
  }, []);

  // Tombol mengikuti tanggung jawab role (Pengaturan → Role & Akses); server
  // memeriksa hal yang sama di setiap request.
  const canSetValidity = can(me, "setup_aging");
  const canSetRelationship = can(me, "setup_relationship");
  const canCreate = can(me, "internal_create");
  // Head Department memutuskan edit anggota timnya dari dashboard; superadmin
  // memakai tab Persetujuan Edit di Pengaturan.
  const canApproveEdits = can(me, "approve_edit_internal") && myRole !== "admin";

  const pickMyTeam = (role: string) => {
    setMyTeam(role);
    if (role) window.localStorage.setItem(MY_TEAM_KEY, role);
    else window.localStorage.removeItem(MY_TEAM_KEY);
  };

  const load = useCallback(() => {
    setLoading(true);
    setNow(new Date());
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

  const statusOf = displayStatusOf;
  const countBy = (s: DisplayStatus) => vendors.filter((v) => statusOf(v) === s).length;

  /** Aging satu baris. Sebelum pemuatan pertama selesai belum ada acuan waktu. */
  const agingFor = (v: Vendor): Aging =>
    now ? agingOf(v, now) : { kind: "unknown", days: 0 };

  // Satu tanggal saja: kapan registrasinya masuk. Pemilih kolom di panel
  // filter dicabut — lihat catatan di DateRangeFilter.
  const dateOf = (v: Vendor) => v.submitted_at;

  const teams = vendors[0]?.teams ?? [];

  const taxGroupsOf = (v: Vendor) =>
    Array.from(new Set((v.mappings ?? []).map((m) => taxObjectGroup(m.object_category))));
  const taxGroups = TAX_GROUPS.filter((g) => vendors.some((v) => taxGroupsOf(v).includes(g)));
  const taxGroupCount = (g: string) =>
    vendors.filter((v) => taxGroupsOf(v).includes(g as TaxGroup)).length;

  /** Registrasi masih menunggu tim ini: berstatus submitted dan belum selesai. */
  const waitingFor = (v: Vendor, role: string) =>
    (v.status ?? "submitted") === "submitted" &&
    !((v.missing_docs_count ?? 0) > 0 && role !== "procurement") &&
    v.teams?.some((x) => x.role === role && !x.done);

  const waitingCount = (role: string) => vendors.filter((v) => waitingFor(v, role)).length;

  /** Antrean kerja: yang menunggu tim yang dipegang pembaca, atau semua yang masuk. */
  const inQueue = (v: Vendor) =>
    myTeam ? Boolean(waitingFor(v, myTeam)) : statusOf(v) === "submitted";

  /**
   * Sudah diperiksa tim ini, tetapi registrasinya masih berjalan.
   *
   * Menutup celah yang membuat registrasi terasa hilang: begitu satu tim
   * menyelesaikan bagiannya, barisnya keluar dari "Antrean saya" — sementara
   * "Selesai" baru memuatnya setelah KETIGA tim rampung. Di antara dua keadaan
   * itu ia hanya ada di "Semua registrasi", dan verifikator yang baru saja
   * mengerjakannya menyimpulkan pekerjaannya lenyap.
   */
  const mineDone = (v: Vendor) =>
    Boolean(myTeam) &&
    (v.status ?? "submitted") === "submitted" &&
    Boolean(v.teams?.some((x) => x.role === myTeam && x.done));

  const mineDoneCount = vendors.filter(mineDone).length;

  const matchView = (v: Vendor) => {
    switch (view) {
      case "queue":
        return inQueue(v);
      case "mine_done":
        return mineDone(v);
      case "edit":
        return statusOf(v) === "edit_pending";
      case "edit_internal":
        return Boolean(v.internal_edit_pending);
      case "fix":
        return statusOf(v) === "rejected";
      case "done":
        return statusOf(v) === "approved";
      default:
        return true;
    }
  };

  const filtered = vendors
    .filter((v) => {
      const q = search.toLowerCase();
      const matchSearch =
        v.vendor_name.toLowerCase().includes(q) ||
        v.registration_no.toLowerCase().includes(q) ||
        v.vendor_tax_category.toLowerCase().includes(q) ||
        taxGroupsOf(v).some((g) => g.toLowerCase().includes(q));
      const matchTax = taxFilter === "" || taxGroupsOf(v).includes(taxFilter as TaxGroup);
      return matchSearch && matchTax && inRange(dateOf(v), range) && matchView(v);
    })
    // Urutan bawaannya: yang paling mendesak di atas — yang sudah kedaluwarsa,
    // lalu yang paling lama menunggu, lalu yang masa berlakunya hampir habis.
    // Itu urutan kerja yang benar, dan membuat kolom Aging bisa dipercaya tanpa
    // disortir manual.
    //
    // Tapi pilihan pembaca menang. Begitu Terbaru atau Terlama dipilih di panel
    // filter tanggal, daftarnya diurutkan menurut tanggal masuk; mengosongkan
    // pilihan itu mengembalikan urutan Aging.
    .sort((a, b) => {
      if (range.sort) {
        const x = (dateOf(a) ?? "").slice(0, 10);
        const y = (dateOf(b) ?? "").slice(0, 10);
        // Yang belum punya tanggal masuk selalu di bawah, ke arah mana pun
        // urutannya — baris tanpa nilai tidak punya tempat yang benar di antara
        // baris yang punya.
        if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1);
        return range.sort === "newest" ? y.localeCompare(x) : x.localeCompare(y);
      }
      return agingRank(agingFor(b)) - agingRank(agingFor(a));
    });

  const queue = vendors
    .filter(inQueue)
    .sort((a, b) => agingRank(agingFor(b)) - agingRank(agingFor(a)));
  const oldest = queue[0];
  const oldestAging = oldest ? agingFor(oldest) : null;
  const oldestAge = oldestAging?.kind === "queue" ? oldestAging.days : null;

  const myTeamLabel = teams.find((x) => x.role === myTeam)?.role_label ?? "";
  const editPendingCount = countBy("edit_pending");
  const internalEditCount = vendors.filter((v) => v.internal_edit_pending).length;

  const open = (v: Vendor) => router.push(staffUrl(`/registrations/${v.id}`));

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
            <div className="hidden min-w-0 sm:block">
              <h1 className="text-sm font-bold text-jne-navy">{t("Verifikasi Registrasi")}</h1>
              <p className="truncate text-[11px] text-zinc-400">
                {myTeamLabel ? tf("Tim {team}", { team: myTeamLabel }) : t("Semua registrasi yang masuk")}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {/* Pengaturan hanya untuk admin. Menyembunyikannya di sini bukan
                pengamanan — backend menolak seluruh /api/admin untuk role lain
                — melainkan supaya verifikator tidak menemukan pintu yang
                setiap kali dibuka menjawab "bukan hak Anda". */}
            {canCreate && (
              <Link
                href={staffUrl("/registrations/new")}
                title="Input satu supplier secara manual"
                className="rounded-lg px-3 py-2 text-sm font-semibold text-zinc-500 transition-all duration-200 hover:bg-jne-bg hover:text-jne-navy"
              >
                {t("+ Supplier")}
              </Link>
            )}
            {canCreate && (
              <Link
                href={staffUrl("/import")}
                title="Impor massal master data vendor dari Excel"
                className="rounded-lg px-3 py-2 text-sm font-semibold text-zinc-500 transition-all duration-200 hover:bg-jne-bg hover:text-jne-navy"
              >
                {t("Impor")}
              </Link>
            )}
            {myRole === "admin" && (
              <Link
                href={staffUrl("/admin")}
                title="Kelola akun internal & data pajak"
                className="rounded-lg px-3 py-2 text-sm font-semibold text-zinc-500 transition-all duration-200 hover:bg-jne-bg hover:text-jne-navy"
              >
                {t("Pengaturan")}
              </Link>
            )}
            {/* Tombol "Sistem ⋯" dicabut dari sini. Isinya antrean email —
                keperluan teknis yang tidak pernah jadi bagian dari pekerjaan
                harian verifikator, tetapi menempati sudut yang paling sering
                dilihat. EmailQueuePanel-nya sendiri masih ada di repo dan bisa
                dipasang kembali di halaman khusus admin bila dibutuhkan. */}
            <Link
              href={staffUrl("/change-password")}
              title="Ganti password akun Anda"
              className="rounded-lg px-3 py-2 text-sm font-semibold text-zinc-500 transition-all duration-200 hover:bg-jne-bg hover:text-jne-navy"
            >
              {t("Ganti Password")}
            </Link>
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

      <main className="mx-auto mt-5 max-w-6xl px-4">
        {/* Edit anggota tim yang menunggu Head Department. Hanya yang boleh
            diputuskan akun ini, dan hanya bila ada — panel kosong setiap hari
            hanya mendorong tabel ke bawah. */}
        {canApproveEdits && (
          <CorrectionRequestsPanel decidableOnly onSessionExpired={onLogout} onDecided={load} />
        )}
        {/* ---------- Baris fokus ----------
            Dua isi saja: berapa yang menunggu, dan pintu masuk ke yang tertua.
            Keduanya didorong ke tepi berlawanan (justify-between) supaya ruang
            kosong di antaranya terbaca sebagai jarak, bukan sebagai lubang —
            sebelumnya keduanya berhimpit di kiri dan menyisakan separuh kartu
            melompong. */}
        {/* relative z-20: selama 0,4 detik animasinya berjalan, kartu ini masih
            membentuk stacking context — dan menu Tim di dalamnya harus tetap
            menang atas baris kendali di bawahnya. Urutan tumpuknya dinyatakan,
            bukan diwariskan dari urutan DOM. */}
        <section className="animate-fade-in relative z-20 flex flex-col gap-5 rounded-2xl border border-jne-border bg-white px-5 py-4 shadow-sm sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-7">
          <div className="min-w-0 shrink-0">
            <div className="flex items-center gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-400">
                {myTeamLabel ? tf("Menunggu bagian {team}", { team: myTeamLabel }) : t("Menunggu verifikasi")}
              </p>
              <TeamMenu
                teams={teams}
                value={myTeam}
                onChange={pickMyTeam}
                countOf={waitingCount}
                allLabel={t("Semua Tim")}
                title={t("Tim Anda")}
              />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-[2.375rem] font-extrabold leading-tight text-jne-navy tabular-nums">
                {queue.length}
              </span>
              <span className="text-xs text-zinc-500">{t("registrasi")}</span>
            </div>
            {oldestAge !== null && (
              <p className={`text-[11.5px] font-semibold ${oldestAge >= 5 ? "text-jne-red" : "text-zinc-500"}`}>
                {tf("Terlama menunggu {n} hari", { n: oldestAge })}
              </p>
            )}
          </div>

          {/* Baris angka pendukung dibuang.
              Dulu ada tiga angka di sini — permintaan ubah, perlu perbaikan,
              sudah disetujui — yang mengulang isi penyaring di bawahnya. Dua
              tempat untuk pekerjaan yang sama membuat mata memilih dulu sebelum
              membaca; penyaringnya yang dipertahankan, karena di sanalah daftar
              yang bersangkutan benar-benar terbuka. Garis pemisah ikut dicabut:
              dengan hanya dua isi yang saling berjauhan, ia memisahkan ruang
              kosong dari ruang kosong. */}

          {oldest && (
            <button
              onClick={() => open(oldest)}
              className="shrink-0 rounded-xl bg-jne-red px-5 py-3 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow"
            >
              {t("Mulai dari yang terlama menunggu")}
              <span className="ml-1.5" aria-hidden>
                →
              </span>
            </button>
          )}
        </section>

        {/* ---------- Satu baris kendali tabel ----------
            Dulu penyaringnya dua baris: enam tab bulat di atas, lalu pencarian
            dan kawan-kawan didorong ke kanan dengan ml-auto. Dua baris untuk
            satu pekerjaan — memilih apa yang dilihat — dan barisan tab yang
            memendek menyisakan lubang di tengah layar lebar. Sekarang semuanya
            satu baris: pilihan tampilan jadi satu menu, dan kotak pencarian
            yang memuai mengisi sisa lebarnya. */}
        <div className="mb-3 mt-5 flex flex-wrap items-center gap-2">
          <ViewMenu
            value={view}
            onChange={setView}
            queueLabel={myTeamLabel ? t("Antrean saya") : t("Menunggu verifikasi")}
            queueCount={queue.length}
            /* Hanya berarti bila pembacanya memegang satu tim — tanpa tim,
               "sudah saya periksa" tidak menunjuk siapa pun. */
            mineDoneCount={myTeam ? mineDoneCount : null}
            editCount={editPendingCount}
            internalEditCount={internalEditCount}
            fixCount={countBy("rejected")}
            allCount={vendors.length}
            doneCount={countBy("approved")}
          />

          <input
            className="min-w-[12rem] flex-1 rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 shadow-sm transition-all focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20 placeholder:text-zinc-400"
            placeholder={t("Cari vendor / no. registrasi…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {taxGroups.length > 1 && (
            <TaxCategoryMenu
              categories={taxGroups}
              value={taxFilter}
              onChange={setTaxFilter}
              countOf={taxGroupCount}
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

        {error && (
          <div className="mb-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-medium text-jne-red">
            {error}
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[1100px] text-left text-sm">
              {/* Kepala tabel abu terang, bukan navy pekat: barisnya sendiri yang
                  perlu perhatian, bukan judul kolomnya. */}
              <thead className="border-b border-jne-border bg-jne-bg/70 text-[10.5px] uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-5 py-3 font-bold">{t("Vendor")}</th>
                  <th className="px-4 py-3 font-bold">{t("Posisi verifikasi")}</th>
                  <th className="px-4 py-3 font-bold">{t("Jenis Transaksi")}</th>
                  <th className="px-4 py-3 font-bold">{t("Objek Pajak")}</th>
                  <th className="px-4 py-3 font-bold" title={t("Apakah vendor sudah boleh ditransaksikan")}>
                    {t("Hubungan Bisnis")}
                  </th>
                  <th className="px-4 py-3 font-bold" title={t("Umur antrean, atau sisa masa berlaku supplier")}>
                    {t("Aging")}
                  </th>
                  <th className="px-4 py-3 font-bold"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-jne-border/60">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-zinc-400">
                      {t("Memuat…")}
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-zinc-400">
                      {view === "mine_done"
                        ? t("Belum ada registrasi yang sudah diverifikasi tim Anda.")
                        : view === "queue"
                        ? t("Tidak ada yang menunggu Anda. Antrean bersih.")
                        : t("Tidak ada registrasi yang cocok dengan filter ini.")}
                    </td>
                  </tr>
                ) : (
                  filtered.map((v) => (
                    <VendorRow
                      key={v.id}
                      v={v}
                      myTeam={myTeam}
                      decider={editSummary?.decider}
                      canDecide={editSummary?.can_decide ?? false}
                      aging={agingFor(v)}
                      onSetValidity={
                        canSetValidity && statusOf(v) === "approved" ? () => setAging(v) : undefined
                      }
                      onSetRelationship={
                        canSetRelationship && statusOf(v) === "approved" ? () => setRelationship(v) : undefined
                      }
                      onOpen={() => open(v)}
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
                {view === "mine_done"
                  ? t("Belum ada registrasi yang sudah diverifikasi tim Anda.")
                  : view === "queue"
                  ? t("Tidak ada yang menunggu Anda. Antrean bersih.")
                  : t("Tidak ada registrasi yang cocok dengan filter ini.")}
              </p>
            ) : (
              <ul className="divide-y divide-jne-border/50">
                {filtered.map((v) => (
                  <VendorCard
                    key={v.id}
                    v={v}
                    myTeam={myTeam}
                    decider={editSummary?.decider}
                    canDecide={editSummary?.can_decide ?? false}
                    aging={agingFor(v)}
                    onSetValidity={
                      canSetValidity && statusOf(v) === "approved" ? () => setAging(v) : undefined
                    }
                    onSetRelationship={
                      canSetRelationship && statusOf(v) === "approved" ? () => setRelationship(v) : undefined
                    }
                    onOpen={() => open(v)}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      </main>

      {/* Popup masa berlaku. Dirender di tingkat halaman, bukan di dalam baris:
          satu popup untuk seluruh tabel, dan posisinya tidak terpengaruh
          scroll baris mana pun. */}
      {relationship && (
        <RelationshipDialog
          vendorId={relationship.id}
          vendorName={relationship.vendor_name}
          value={relationship.business_relationship}
          onClose={() => setRelationship(null)}
          onSaved={load}
          onSessionExpired={onLogout}
        />
      )}

      {aging && (
        <ValidityDialog
          vendorId={aging.id}
          vendorName={aging.vendor_name}
          validUntil={aging.valid_until}
          onClose={() => setAging(null)}
          onSaved={load}
          onSessionExpired={onLogout}
        />
      )}
    </div>
  );
}

// ================= Bagian baris fokus =================

// ================= Penyaring =================

/**
 * Pilihan tampilan daftar — satu menu, bukan enam tab.
 *
 * Enam tab bulat memakan satu baris penuh dan memaksa kendali lain turun ke
 * baris kedua, padahal hanya satu yang aktif pada satu waktu. Angkanya tidak
 * hilang: ia pindah ke dalam menu, di sebelah tiap pilihan, dan yang sedang
 * dipilih ikut tercetak pada tombolnya.
 *
 * Bentuknya sengaja meniru TaxCategoryMenu di bawah — sesama penyaring pada
 * baris yang sama sebaiknya tidak tampil sebagai dua jenis kendali berbeda.
 */
function ViewMenu({
  value,
  onChange,
  queueLabel,
  queueCount,
  mineDoneCount,
  editCount,
  internalEditCount,
  fixCount,
  allCount,
  doneCount,
}: {
  value: View;
  onChange: (v: View) => void;
  queueLabel: string;
  queueCount: number;
  /** null = pembaca tidak memegang tim, jadi pilihannya ditiadakan. */
  mineDoneCount: number | null;
  editCount: number;
  internalEditCount: number;
  fixCount: number;
  allCount: number;
  doneCount: number;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  /** hint = penjelasan lengkap, muncul sebagai tooltip saat kursor di atasnya. */
  type Item = { view: View; label: string; count: number; hint: string };

  // Label sengaja pendek — konteksnya dibawa judul kelompok, bukan diulang di
  // setiap baris. Label panjang terpotong "…" di menu selebar ini, dan label
  // yang terpotong tidak bisa dibedakan satu sama lain.
  const statusItems: Item[] = [
    // Dua label "Menunggu …" menyebut siapa yang sedang ditunggu: tim JNE
    // (verifikasi) atau supplier (perbaikan). "Perlu perbaikan" saja tidak
    // menjawab perbaikan oleh siapa.
    {
      view: "queue",
      label: queueLabel,
      count: queueCount,
      hint: t("Registrasi yang menunggu diverifikasi tim JNE."),
    },
    ...(mineDoneCount === null
      ? []
      : [
          {
            view: "mine_done" as View,
            label: t("Sudah diverifikasi"),
            count: mineDoneCount,
            hint: t("Bagian tim Anda sudah selesai, tim lain masih memeriksa."),
          },
        ]),
    {
      view: "fix",
      label: t("Menunggu supplier"),
      count: fixCount,
      hint: t("Ada data yang ditolak — registrasi dikembalikan dan supplier sedang memperbaikinya."),
    },
    { view: "done", label: t("Disetujui"), count: doneCount, hint: t("Sudah disetujui ketiga tim.") },
    { view: "all", label: t("Semua"), count: allCount, hint: t("Seluruh registrasi, apa pun statusnya.") },
  ];

  // Dua jenis permintaan ubah dipisah: yang dari supplier diputuskan tim
  // pemegang Approve Request to Edit, yang dari tim internal diputuskan Head
  // Department tim pengusulnya — orangnya berbeda, jadi daftarnya pun.
  //
  // Hanya tampil bila ada isinya (atau sedang dipilih). Hampir sepanjang hari
  // keduanya nol, dan dua baris "0" yang selalu ada hanya memperpanjang menu.
  // Head Department tetap melihat usulan yang menunggunya di panel
  // persetujuan di atas daftar.
  const requestItems: Item[] = [
    {
      view: "edit" as View,
      label: t("Dari supplier"),
      count: editCount,
      hint: t("Supplier minta mengubah data yang sudah disetujui; menunggu keputusan."),
    },
    {
      view: "edit_internal" as View,
      label: t("Edit internal"),
      count: internalEditCount,
      hint: t("Edit dari PIC yang menunggu persetujuan Head Department."),
    },
  ].filter((it) => it.count > 0 || it.view === value);

  const items = [...statusItems, ...requestItems];
  const current = items.find((x) => x.view === value) ?? items[0];

  const renderItem = (it: Item) => (
    <button key={it.view} onClick={() => pick(it.view)} title={it.hint} className={itemCls(value === it.view)}>
      <CheckMark shown={value === it.view} />
      <span className="min-w-0 flex-1 truncate">{it.label}</span>
      <span
        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
          it.count > 0 ? "bg-jne-navy/10 text-jne-navy" : "bg-jne-bg text-zinc-400"
        }`}
      >
        {it.count}
      </span>
    </button>
  );

  const pick = (v: View) => {
    onChange(v);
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
        title={t("Pilih daftar yang ditampilkan")}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-lg bg-jne-navy px-3.5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-navy/90"
      >
        <span className="max-w-[13rem] truncate">
          {current.view === "edit" || current.view === "edit_internal"
            ? `${t("Permintaan ubah")} · ${current.label}`
            : current.label}
        </span>
        <span className="tabular-nums text-white/70">{current.count}</span>
        <ChevronIcon open={open} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />

          <div className="absolute left-0 top-full z-40 mt-2 w-[min(17rem,calc(100vw-2rem))] rounded-2xl border border-jne-border bg-white p-1.5 shadow-lg">
            <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wide text-zinc-400">
              {t("Tampilan")}
            </p>

            {statusItems.map(renderItem)}

            {requestItems.length > 0 && (
              <>
                <p className="mt-1 border-t border-jne-border px-2.5 pb-1 pt-2.5 text-[10px] font-bold uppercase tracking-wide text-zinc-400">
                  {t("Permintaan ubah")}
                </p>
                {requestItems.map(renderItem)}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Menu tim.
 *
 * Bukan <select> bawaan: menu native digambar oleh sistem operasi, jadi
 * warnanya mengikuti tema OS dan tidak bisa disamakan dengan kendali di
 * sebelahnya. Satu-satunya cara membuatnya konsisten adalah menggambar sendiri.
 */
function TeamMenu({
  teams,
  value,
  onChange,
  countOf,
  allLabel,
  title,
}: {
  teams: TeamStatus[];
  value: string;
  onChange: (role: string) => void;
  countOf: (role: string) => number;
  allLabel: string;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = teams.find((x) => x.role === value);

  if (teams.length < 2) return null;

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
        title={title}
        aria-expanded={open}
        className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-jne-red transition-colors hover:bg-jne-bg"
      >
        {selected ? selected.role_label : allLabel}
        <ChevronIcon open={open} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />
          <div className="absolute left-0 top-full z-40 mt-2 w-[min(15rem,calc(100vw-2rem))] rounded-2xl border border-jne-border bg-white p-1.5 shadow-lg">
            <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wide text-zinc-400">
              {title}
            </p>

            <button onClick={() => pick("")} className={itemCls(value === "")}>
              <CheckMark shown={value === ""} />
              {allLabel}
            </button>

            {teams.map((team) => (
              <button key={team.role} onClick={() => pick(team.role)} className={itemCls(value === team.role)}>
                <CheckMark shown={value === team.role} />
                <span className="min-w-0 flex-1 truncate">{team.role_label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    countOf(team.role) > 0 ? "bg-warning-100 text-warning-800" : "bg-jne-bg text-zinc-400"
                  }`}
                >
                  {countOf(team.role)}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function TaxCategoryMenu({
  categories,
  value,
  onChange,
  countOf,
}: {
  categories: string[];
  value: string;
  onChange: (cat: string) => void;
  countOf: (cat: string) => number;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const label = value ? t(value) : t("Semua Jenis");

  const pick = (cat: string) => {
    onChange(cat);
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
        title={t("Saring menurut jenis pengadaan vendor")}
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
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />

          <div className="absolute right-0 top-full z-40 mt-2 w-[min(15rem,calc(100vw-2rem))] rounded-2xl border border-jne-border bg-white p-1.5 shadow-lg">
            <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wide text-zinc-400">
              {t("Jenis Transaksi")}
            </p>

            <button onClick={() => pick("")} className={itemCls(value === "")}>
              <CheckMark shown={value === ""} />
              {t("Semua Jenis")}
            </button>

            {categories.map((cat) => (
              <button key={cat} onClick={() => pick(cat)} className={itemCls(value === cat)}>
                <CheckMark shown={value === cat} />
                <span className="min-w-0 flex-1 truncate">{t(cat)}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    countOf(cat) > 0 ? "bg-jne-navy/10 text-jne-navy" : "bg-jne-bg text-zinc-400"
                  }`}
                >
                  {countOf(cat)}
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
      className={`h-3.5 w-3.5 shrink-0 opacity-60 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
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

// ================= Isi baris =================

/**
 * Jenis Transaksi atau Objek Pajak seluruh objek pajak vendor (UAT
 * 2026-11-26) — isinya sama dengan sheet Vendor Tax di export. Satu baris per
 * nilai; nama panjang dipotong, lengkapnya di tooltip.
 */
function TaxMappingList({ vendor, field }: { vendor: Vendor; field: "object_category" | "object_type" }) {
  const { t } = useI18n();
  const values = Array.from(new Set((vendor.mappings ?? []).map((m) => m[field].trim()).filter(Boolean)));
  if (values.length === 0) return <span className="text-xs text-zinc-400">-</span>;
  return (
    <ul className="space-y-0.5">
      {values.map((x) => (
        <li key={x} title={t(x)} className="truncate text-xs text-zinc-700">
          {t(x)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Posisi tiap tim, digambar apa adanya sebagai tiga lencana.
 *
 * Versi sebelumnya memadatkannya jadi satu angka "2/3" dengan rincian di
 * tooltip, karena tiga lencana berwarna di setiap baris membuat tabel terbaca
 * seperti dinding warna. Yang membuatnya terbaca sekarang bukan jumlah
 * lencananya, tapi bahwa hanya SATU yang berwarna kuat: bagian yang menunggu.
 * Sisanya abu atau hijau pucat, jadi mata langsung berhenti di tempat yang
 * benar — dan pertanyaan "siapa yang belum" terjawab tanpa hover.
 */
function TeamTrack({
  teams,
  myTeam,
  blockedDocs = false,
}: {
  teams: TeamStatus[];
  myTeam: string;
  blockedDocs?: boolean;
}) {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap items-center gap-1">
      {teams.map((team) => {
        const waitingDocs = blockedDocs && team.role !== "procurement" && !team.done;
        const mine = team.role === myTeam && !waitingDocs;
        const cls = team.done
          ? team.has_rejection
            ? "bg-danger-50 text-jne-red"
            : "bg-success-50 text-success-700"
          : mine
            ? "bg-jne-red text-white"
            : "bg-jne-bg text-zinc-400";
        return (
          <span
            key={team.role}
            title={
              team.done
                ? `${team.role_label} — ${team.reviewer || "?"}${team.signed_at ? ` (${team.signed_at})` : ""}`
                : waitingDocs
                  ? `${team.role_label} — ${t("menunggu Procurement mengunggah seluruh dokumen wajib")}`
                  : `${team.role_label} — ${t("belum diperiksa")}`
            }
            className={`max-w-[9rem] truncate rounded-md px-1.5 py-0.5 text-[10.5px] font-bold ${cls}`}
          >
            {team.role_label}
            <span className="ml-1 font-semibold opacity-80">
              {team.done ? (team.has_rejection ? "✕" : "✓") : mine ? t("· Anda") : "—"}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/**
 * Kolom Aging: titik berwarna + satu keterangan pendek.
 *
 * Titiknya dipertahankan dari versi "Usia" karena itu yang membuat kolom ini
 * bisa dipindai tanpa dibaca. Yang berubah adalah artinya mengikuti status
 * baris — lihat lib/aging.ts.
 */
function AgingCell({
  aging,
  validUntil,
  onSet,
}: {
  aging: Aging;
  validUntil: string | null;
  /** Terisi bila pembacanya boleh menetapkan masa berlaku dari sini. */
  onSet?: () => void;
}) {
  const { t, tf } = useI18n();

  const tanggal = formatDateID(validUntil);
  const sisa = aging.days;

  switch (aging.kind) {
    // "queue" sengaja tidak punya cabang di sini — ia jatuh ke default dan
    // kolomnya dibiarkan kosong.
    //
    // Kolom ini bertanya "data ini boleh dipakai sampai kapan", dan pertanyaan
    // itu belum ada jawabannya sebelum datanya sendiri dinyatakan benar. Yang
    // dulu tampil di situ — umur antrean — menjawab pertanyaan lain, dan
    // pertanyaan itu sudah dijawab kolom Posisi verifikasi di sebelahnya.
    // Umurnya tetap dihitung di balik layar: urutan baris dan angka "Tertua
    // menunggu N hari" pada kartu fokus masih memakainya.
    case "expired":
      return (
        <AgingBody
          dot="bg-jne-red"
          tone="text-jne-red"
          title={tf("Berlaku sampai {tanggal}", { tanggal })}
          note={tf("lewat {n} hari", { n: -sisa })}
          onSet={onSet}
        >
          {t("Kedaluwarsa")}
        </AgingBody>
      );

    case "soon":
      return (
        <AgingBody
          dot="bg-warning-500"
          tone="text-warning-700"
          title={tf("Berlaku sampai {tanggal}", { tanggal })}
          note={tanggal}
          onSet={onSet}
        >
          {sisa === 0 ? t("berakhir hari ini") : tf("{n} hari lagi", { n: sisa })}
        </AgingBody>
      );

    case "valid":
      return (
        <AgingBody
          dot="bg-success-500"
          tone="text-zinc-500"
          title={tf("Berlaku sampai {tanggal}", { tanggal })}
          note={tanggal}
          onSet={onSet}
        >
          {tf("{n} hari lagi", { n: sisa })}
        </AgingBody>
      );

    case "unset":
      // Bukan tanda hubung: masa berlaku yang belum ditetapkan adalah pekerjaan
      // Procurement yang belum selesai, dan itu pantas terbaca sebagai sesuatu.
      return (
        <AgingBody
          dot="bg-info-400"
          tone="text-info-700"
          onSet={onSet}
          title={t("Klik untuk menetapkan masa berlaku supplier ini")}
        >
          {t("Belum diatur")}
        </AgingBody>
      );

    default:
      return <span className="text-xs text-zinc-400">-</span>;
  }
}

/**
 * Sel Hubungan Bisnis pada daftar registrasi.
 *
 * Bentuknya mengikuti AgingBody di bawah: keterangan biasa untuk yang tidak
 * berhak menyetel, tombol untuk yang berhak. Menggambar semuanya sebagai tombol
 * akan menjanjikan sesuatu yang ditolak backend saat ditekan.
 *
 * Kosong untuk registrasi yang belum disetujui — bukan karena tampilannya,
 * melainkan karena pertanyaannya belum ada jawabannya: menyatakan vendor boleh
 * dibelanjakan sementara datanya masih diperiksa berarti memberi izin atas
 * sesuatu yang belum tentu benar. Backend menolaknya juga.
 */
function RelationshipCell({
  value,
  onSet,
  compact,
}: {
  value: string;
  onSet?: () => void;
  compact?: boolean;
}) {
  const { t } = useI18n();

  if (!onSet) {
    if (!value) return <span className="text-xs text-zinc-400">-</span>;
    return <RelationshipBadge value={value} />;
  }

  return (
    <button
      type="button"
      onClick={onSet}
      title={t("Klik untuk menetapkan hubungan bisnis vendor ini")}
      className={`rounded-lg border border-transparent transition-colors hover:border-jne-border hover:bg-jne-bg ${
        compact ? "-mx-1 -my-0.5 px-1 py-0.5" : "-mx-2 -my-1 px-2 py-1"
      }`}
    >
      {value ? (
        <RelationshipBadge value={value} />
      ) : (
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="size-[7px] shrink-0 rounded-full bg-info-400" aria-hidden />
          <span className="text-xs font-bold text-info-700">{t("Belum diatur")}</span>
        </span>
      )}
    </button>
  );
}

/**
 * Penanda vendor hasil impor massal.
 *
 * Statusnya "approved" tanpa satu pun tim pernah memeriksanya — datanya memang
 * sudah lama berjalan di ERP. Tetapi "approved" di sistem ini selama ini
 * berarti "tiga tim sudah mencentang bagiannya", dan dua hal berbeda yang
 * tampil sama adalah cara paling rapi untuk menyesatkan orang.
 */
function ImportedTag({ v }: { v: Vendor }) {
  const { t, tf } = useI18n();
  if (!v.imported_by) return null;
  return (
    <>
      <span className="mt-1 inline-flex rounded-full bg-info-100 px-2 py-0.5 text-[10px] font-bold uppercase text-info-700">
        {t("Impor")}
      </span>
      {/* Siapa & kapan ditulis apa adanya, bukan disembunyikan di balik
          tooltip. Tooltip hanya terbaca kalau ada yang menduga di situ ada
          sesuatu — dan pertanyaan "ini siapa yang memasukkan?" justru muncul
          pada orang yang belum tahu jawabannya ada di sana. */}
      <p className="mt-0.5 text-[10px] leading-tight text-zinc-400">
        {tf("Diimpor {oleh}{kapan}", {
          oleh: v.imported_by,
          kapan: v.imported_at ? " · " + v.imported_at : "",
        })}
      </p>
    </>
  );
}

function AgingBody({
  dot,
  tone,
  title,
  note,
  onSet,
  children,
}: {
  dot: string;
  tone: string;
  title: string;
  note?: string;
  onSet?: () => void;
  children: ReactNode;
}) {
  const isi = (
    <>
      <span className={`size-[7px] shrink-0 rounded-full ${dot}`} aria-hidden />
      <span className={`text-xs font-bold tabular-nums ${tone}`}>{children}</span>
      {note && <span className="text-[10.5px] text-zinc-400">{note}</span>}
    </>
  );

  // Tanpa hak menyetel, ini tetap keterangan biasa. Menggambar semuanya sebagai
  // tombol akan menjanjikan sesuatu yang ditolak backend saat ditekan.
  if (!onSet) {
    return (
      <span className="flex items-center gap-1.5 whitespace-nowrap" title={title}>
        {isi}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={onSet}
      title={title}
      className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-transparent px-2 py-1 -mx-2 -my-1 transition-colors hover:border-jne-border hover:bg-jne-bg"
    >
      {isi}
    </button>
  );
}

/** Nomor registrasi + penanda kalau ini kiriman perbaikan, bukan yang pertama. */
function RegNo({ v }: { v: Vendor }) {
  const { tf } = useI18n();
  return (
    <p className="mt-0.5 font-mono text-[11px] font-semibold text-jne-red">
      {v.registration_no}
      {v.revision > 0 && (
        <span className="ml-1.5 font-sans font-semibold text-zinc-400">
          {tf("· perbaikan ke-{n}", { n: v.revision })}
        </span>
      )}
    </p>
  );
}

function VendorRow({
  v,
  myTeam,
  onOpen,
  decider,
  canDecide,
  aging,
  onSetValidity,
  onSetRelationship,
}: {
  v: Vendor;
  myTeam: string;
  onOpen: () => void;
  decider?: string;
  /** true bila pembacanya berhak memutuskan permintaan ubah data. */
  canDecide: boolean;
  aging: Aging;
  /** Terisi hanya bila pembacanya berhak menetapkan masa berlaku. */
  onSetValidity?: () => void;
  /** Sama syaratnya: hanya Procurement, hanya registrasi yang sudah disetujui. */
  onSetRelationship?: () => void;
}) {
  const { t, tf } = useI18n();
  const status = displayStatusOf(v);
  const teams = v.teams ?? [];
  const submitted = (v.status ?? "submitted") === "submitted";
  const missingDocsCount = submitted ? (v.missing_docs_count ?? 0) : 0;
  const blockedDocs = missingDocsCount > 0;
  const canUploadMissing = blockedDocs && (!myTeam || myTeam === "procurement");
  // Permintaan ubah data menunggu keputusan pembacanya sendiri: itu pekerjaan
  // yang harus ditinjau, bukan sekadar detail untuk dilihat.
  const actionable = (submitted && (!blockedDocs || canUploadMissing)) || (status === "edit_pending" && canDecide);

  return (
    <tr className="cursor-pointer transition-colors hover:bg-jne-bg/60" onClick={onOpen}>
      <td className="px-5 py-3.5">
        <p className="font-semibold text-jne-navy">{v.vendor_name}</p>
        <RegNo v={v} />
        <ImportedTag v={v} />
      </td>

      {/* Kolom ini menjawab satu pertanyaan: bagian siapa yang sedang ditunggu.
          Untuk registrasi yang tidak sedang diverifikasi, jawabannya adalah
          statusnya sendiri. */}
      <td className="px-4 py-3.5">
        {submitted && teams.length > 0 ? (
          <div className="flex flex-col gap-1">
            {blockedDocs && (
              <span
                title={t("Dokumen wajib belum lengkap diunggah Procurement. Tax dan Treasury belum dapat memverifikasi.")}
                className="inline-flex w-fit rounded-full bg-warning-100 px-2 py-0.5 text-[10.5px] font-bold text-warning-800"
              >
                {tf("Menunggu {n} dokumen wajib", { n: missingDocsCount })}
              </span>
            )}
            <TeamTrack teams={teams} myTeam={myTeam} blockedDocs={blockedDocs} />
          </div>
        ) : (
          <span
            title={
              status === "edit_pending" && decider
                ? tf("Menunggu keputusan tim {team}", { team: decider })
                : undefined
            }
            className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${DISPLAY_STATUS_CLASS[status]}`}
          >
            {t(DISPLAY_STATUS_LABEL[status])}
          </span>
        )}
      </td>

      <td className="max-w-[220px] px-4 py-3.5">
        <TaxMappingList vendor={v} field="object_category" />
      </td>
      <td className="max-w-[220px] px-4 py-3.5">
        <TaxMappingList vendor={v} field="object_type" />
      </td>

      {/* Klik pada dua sel ini TIDAK boleh ikut membuka registrasinya —
          stopPropagation ada karena seluruh barisnya sendiri sudah bisa diklik. */}
      <td className="px-4 py-3.5" onClick={(e) => onSetRelationship && e.stopPropagation()}>
        <RelationshipCell value={v.business_relationship} onSet={onSetRelationship} />
      </td>

      <td className="px-4 py-3.5" onClick={(e) => onSetValidity && e.stopPropagation()}>
        <AgingCell aging={aging} validUntil={v.valid_until} onSet={onSetValidity} />
      </td>

      <td className="w-px whitespace-nowrap px-4 py-3.5 text-right">
        <span
          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold ${
            actionable ? "bg-jne-red text-white" : "border border-jne-border text-jne-navy"
          }`}
        >
          {canUploadMissing ? t("Lengkapi Dokumen") : actionable ? t("Review") : t("Detail")}
          <span aria-hidden>→</span>
        </span>
      </td>
    </tr>
  );
}

/**
 * Baris yang sama untuk layar sempit.
 *
 * Bukan tabel yang dimampatkan, melainkan susunan lain dari data yang sama:
 * nama vendor dan posisi verifikasi di atas, umur dan jenis pengadaan menyusul
 * sebagai satu baris kecil.
 */
function VendorCard({
  v,
  myTeam,
  onOpen,
  decider,
  canDecide,
  aging,
  onSetValidity,
  onSetRelationship,
}: {
  v: Vendor;
  myTeam: string;
  onOpen: () => void;
  decider?: string;
  /** true bila pembacanya berhak memutuskan permintaan ubah data. */
  canDecide: boolean;
  aging: Aging;
  /** Terisi hanya bila pembacanya berhak menetapkan masa berlaku. */
  onSetValidity?: () => void;
  /** Sama syaratnya: hanya Procurement, hanya registrasi yang sudah disetujui. */
  onSetRelationship?: () => void;
}) {
  const { t, tf } = useI18n();
  const status = displayStatusOf(v);
  const teams = v.teams ?? [];
  const submitted = (v.status ?? "submitted") === "submitted";
  const missingDocsCount = submitted ? (v.missing_docs_count ?? 0) : 0;
  const blockedDocs = missingDocsCount > 0;
  const canUploadMissing = blockedDocs && (!myTeam || myTeam === "procurement");
  // Permintaan ubah data menunggu keputusan pembacanya sendiri: itu pekerjaan
  // yang harus ditinjau, bukan sekadar detail untuk dilihat.
  const actionable = (submitted && (!blockedDocs || canUploadMissing)) || (status === "edit_pending" && canDecide);

  return (
    <li>
      {/* Bukan <button>.
          Kartu ini memuat sel Aging, yang untuk Procurement adalah tombol
          tersendiri — dan <button> di dalam <button> bukan HTML yang sah, jadi
          React menggagalkan hydration-nya. Perannya dinyatakan lewat role +
          tabIndex + penanganan tombol keyboard, persis seperti baris tabel di
          layar lebar yang juga cuma <tr onClick>. */}
      <div
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen();
          }
        }}
        className="flex w-full cursor-pointer flex-col gap-2 px-4 py-3.5 text-left transition-colors active:bg-jne-bg/70"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-semibold text-jne-navy">{v.vendor_name}</p>
            <RegNo v={v} />
            <ImportedTag v={v} />
          </div>
          {/* Sama seperti di tabel: menekan Aging atau Hubungan Bisnis tidak
              boleh ikut membuka registrasinya, karena seluruh kartunya sendiri
              sudah bisa diklik. */}
          <div className="flex flex-col items-end gap-1.5">
            <div onClick={(e) => onSetValidity && e.stopPropagation()}>
              <AgingCell aging={aging} validUntil={v.valid_until} onSet={onSetValidity} />
            </div>
            <div onClick={(e) => onSetRelationship && e.stopPropagation()}>
              <RelationshipCell value={v.business_relationship} onSet={onSetRelationship} compact />
            </div>
          </div>
        </div>

        {submitted && teams.length > 0 ? (
          <div className="flex flex-col gap-1">
            {blockedDocs && (
              <span
                title={t("Dokumen wajib belum lengkap diunggah Procurement. Tax dan Treasury belum dapat memverifikasi.")}
                className="inline-flex w-fit rounded-full bg-warning-100 px-2 py-0.5 text-[10.5px] font-bold text-warning-800"
              >
                {tf("Menunggu {n} dokumen wajib", { n: missingDocsCount })}
              </span>
            )}
            <TeamTrack teams={teams} myTeam={myTeam} blockedDocs={blockedDocs} />
          </div>
        ) : (
          <span
            title={
              status === "edit_pending" && decider
                ? tf("Menunggu keputusan tim {team}", { team: decider })
                : undefined
            }
            className={`w-fit rounded-full px-2.5 py-1 text-[11px] font-bold ${DISPLAY_STATUS_CLASS[status]}`}
          >
            {t(DISPLAY_STATUS_LABEL[status])}
          </span>
        )}

        <div className="grid grid-cols-2 gap-x-3 text-[11px]">
          <div className="min-w-0">
            <p className="font-bold uppercase tracking-wide text-zinc-400">{t("Jenis Transaksi")}</p>
            <TaxMappingList vendor={v} field="object_category" />
          </div>
          <div className="min-w-0">
            <p className="font-bold uppercase tracking-wide text-zinc-400">{t("Objek Pajak")}</p>
            <TaxMappingList vendor={v} field="object_type" />
          </div>
        </div>

        <div className="flex items-center text-[11px]">
          <span className="ml-auto font-bold text-jne-navy">
            {canUploadMissing ? t("Lengkapi Dokumen") : actionable ? t("Review") : t("Detail")} →
          </span>
        </div>
      </div>
    </li>
  );
}

