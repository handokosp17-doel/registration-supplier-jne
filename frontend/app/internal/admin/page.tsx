"use client";

// Layar superadmin: akun internal, role & akses, data pajak, dropdown,
// persetujuan edit tim internal & audit log.
//
// Role & Akses (RolesPanel): role PIC / Head Department per tim, tanggung
// jawabnya, dan field ownership — siapa memegang data apa.
//
// Persetujuan Edit: edit data registrasi oleh PIC baru berlaku setelah Head
// Department timnya — atau superadmin — menyetujuinya (backend
// vendor/correction_request.go). Tab ini menampilkan seluruh usulan.
//
// Dropdown (OptionsPanel) datang belakangan, dengan alasan yang sama dengan
// Data Pajak di bawah: bank, mata uang, negara, wilayah, dan tipe-tipe isian
// lain dulu hanya bisa diubah dengan menyunting kode.
//
// Dua hal yang sampai sekarang hanya bisa diubah dengan menyentuh database atau
// menyunting berkas seed lalu me-restart backend:
//
//   Pengguna   — akun staf lahir dari seeding, satu per role. Tim yang isinya
//                lebih dari satu orang terpaksa berbagi username, dan
//                memindahkan seseorang ke tim lain berarti UPDATE manual.
//   Data Pajak — tarif dan daftar objek pajak yang dilihat supplier. Perubahan
//                dari DJP menunggu deployment berikutnya.
//
// Keduanya digabung di satu halaman, bukan dua, karena keduanya dipakai jarang
// dan oleh orang yang sama. Dua entri menu untuk pekerjaan sekali sebulan hanya
// menambah tempat yang harus dicari.
//
// Hapus ada di kedua tab, tetapi bersyarat, dan syaratnya beda menurut apa
// yang menunjuk barisnya. Baris pajak yang sudah dipakai registrasi tidak bisa
// dihapus sama sekali — menghapusnya membuat tarif yang tercatat pada vendor
// kehilangan artinya. Akun boleh dihapus (riwayat verifikasi menyimpan nama
// pemeriksanya sebagai teks, bukan foreign key), kecuali akun Anda sendiri dan
// admin aktif yang terakhir.

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AssignableRole, StaffIdentity, StaffUser } from "@/lib/types";
import { adminJson, clearAdminSession, isSessionExpired } from "@/lib/adminAuth";
import { useAdminGuard } from "@/lib/useAuthGuard";
import { staffUrl } from "@/lib/staffPath";
import TaxPanel from "./TaxPanel";
import AuditPanel from "./AuditPanel";
import OptionsPanel from "./OptionsPanel";
import CorrectionRequestsPanel from "../CorrectionRequestsPanel";
import RolesPanel from "./RolesPanel";

type Tab = "users" | "roles" | "tax" | "options" | "corrections" | "audit";

export default function AdminSettingsPage() {
  const guard = useAdminGuard();
  if (guard === "checking") return null;
  return <Settings />;
}

function Settings() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("users");
  const [role, setRole] = useState("");
  const [checked, setChecked] = useState(false);

  const onExpired = useCallback(() => {
    void clearAdminSession().finally(() => router.replace(staffUrl("/login?expired=1")));
  }, [router]);

  // Halaman ini tetap dijaga backend pada setiap request; yang di sini hanya
  // menghindari menampilkan layar yang seluruh isinya akan ditolak.
  useEffect(() => {
    adminJson<StaffIdentity>("/api/auth/me")
      .then((me) => setRole(me.role ?? ""))
      .catch(() => setRole(""))
      .finally(() => setChecked(true));
  }, []);

  if (!checked) return null;

  if (role !== "admin") {
    return (
      <Shell>
        <div className="rounded-2xl border border-jne-border bg-white p-8 text-center shadow-sm">
          <p className="text-sm text-zinc-500">Halaman ini hanya untuk akun admin.</p>
          <Link href={staffUrl()} className="mt-4 inline-block text-sm font-semibold text-jne-red hover:underline">
            ← Kembali ke Dashboard
          </Link>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="mb-4 flex flex-wrap gap-2">
        <TabButton label="Pengguna" active={tab === "users"} onClick={() => setTab("users")} />
        <TabButton label="Role & Akses" active={tab === "roles"} onClick={() => setTab("roles")} />
        <TabButton label="Data Pajak" active={tab === "tax"} onClick={() => setTab("tax")} />
        <TabButton label="Dropdown" active={tab === "options"} onClick={() => setTab("options")} />
        <TabButton label="Persetujuan Edit" active={tab === "corrections"} onClick={() => setTab("corrections")} />
        <TabButton label="Audit Log" active={tab === "audit"} onClick={() => setTab("audit")} />
      </div>

      {tab === "users" ? (
        <UsersPanel onExpired={onExpired} />
      ) : tab === "roles" ? (
        <RolesPanel onExpired={onExpired} />
      ) : tab === "tax" ? (
        <TaxPanel onExpired={onExpired} />
      ) : tab === "options" ? (
        <OptionsPanel onExpired={onExpired} />
      ) : tab === "corrections" ? (
        <CorrectionRequestsPanel onSessionExpired={onExpired} />
      ) : (
        <AuditPanel onExpired={onExpired} />
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-jne-bg pb-20">
      <header className="sticky top-0 z-40 bg-white shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-9 w-auto shrink-0 sm:h-11" />
            <div className="hidden sm:block h-8 w-px bg-jne-border" />
            <div className="hidden min-w-0 sm:block">
              <h1 className="text-sm font-bold text-jne-navy">Pengaturan</h1>
              <p className="truncate text-[11px] text-zinc-400">Akun internal, role & akses, data pajak, dropdown, persetujuan edit & audit log</p>
            </div>
          </div>
          <Link
            href={staffUrl()}
            className="rounded-lg bg-jne-navy px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-jne-navy/90"
          >
            ← Dashboard
          </Link>
        </div>
        <div className="jne-accent-line" />
      </header>

      <main className="mx-auto mt-6 max-w-6xl px-4">{children}</main>
    </div>
  );
}

function TabButton({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-4 py-2 text-xs font-bold transition-all ${
        active
          ? "bg-jne-navy text-white shadow-sm"
          : "border border-jne-border bg-white text-zinc-500 hover:bg-jne-bg hover:text-jne-navy"
      }`}
    >
      {label}
    </button>
  );
}

// ================= Pengguna =================

function UsersPanel({ onExpired }: { onExpired: () => void }) {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [roles, setRoles] = useState<AssignableRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    adminJson<{ users: StaffUser[]; roles: AssignableRole[] }>("/api/admin/users")
      .then((d) => {
        setUsers(d.users ?? []);
        setRoles(d.roles ?? []);
      })
      .catch((e) => {
        if (isSessionExpired(e)) return onExpired();
        setNote({ ok: false, text: e instanceof Error ? e.message : "Gagal memuat" });
      })
      .finally(() => setLoading(false));
  }, [onExpired]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  const save = async (u: StaffUser, patch: Partial<StaffUser>) => {
    setNote(null);
    try {
      const d = await adminJson<{ message: string }>(`/api/admin/users/${u.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      setNote({ ok: true, text: d.message });
      load();
    } catch (e) {
      if (isSessionExpired(e)) return onExpired();
      setNote({ ok: false, text: e instanceof Error ? e.message : "Gagal menyimpan" });
    }
  };

  const kirimAktivasi = async (u: StaffUser) => {
    setNote(null);
    try {
      const d = await adminJson<{ message: string }>(`/api/admin/users/${u.id}/activation`, { method: "POST" });
      setNote({ ok: true, text: d.message });
    } catch (e) {
      if (isSessionExpired(e)) return onExpired();
      setNote({ ok: false, text: e instanceof Error ? e.message : "Gagal mengirim ulang aktivasi" });
    }
  };

  const hapus = async (u: StaffUser) => {
    setNote(null);
    try {
      const d = await adminJson<{ message: string }>(`/api/admin/users/${u.id}`, { method: "DELETE" });
      setNote({ ok: true, text: d.message });
      load();
    } catch (e) {
      if (isSessionExpired(e)) return onExpired();
      setNote({ ok: false, text: e instanceof Error ? e.message : "Gagal menghapus" });
    }
  };

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-zinc-500">
          <span className="font-semibold text-jne-navy">Nonaktifkan</span> untuk staf yang sudah keluar — barisnya tetap ada
          dan riwayatnya tetap terbaca. Hapus permanen tersedia untuk akun yang memang salah dibuat; akun Anda sendiri dan
          admin aktif yang terakhir tidak bisa dihapus.
        </p>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="shrink-0 rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark"
        >
          {adding ? "Tutup" : "+ Tambah User"}
        </button>
      </div>

      <Note note={note} />

      {adding && (
        <AddUserForm
          roles={roles}
          onCancel={() => setAdding(false)}
          onExpired={onExpired}
          onDone={(text) => {
            setAdding(false);
            setNote({ ok: true, text });
            load();
          }}
        />
      )}

      <div className="overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-jne-border bg-jne-bg/70 text-[10.5px] uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="px-4 py-3 font-bold">Username</th>
              <th className="px-4 py-3 font-bold">Role</th>
              <th className="px-4 py-3 font-bold">Email</th>
              <th className="px-4 py-3 font-bold">Status</th>
              <th className="px-4 py-3 font-bold"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-jne-border/60">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-zinc-400">
                  Memuat…
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <UserRow
                  key={u.id}
                  u={u}
                  roles={roles}
                  onSave={save}
                  onDelete={hapus}
                  onResendActivation={kirimAktivasi}
                />
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function UserRow({
  u,
  roles,
  onSave,
  onDelete,
  onResendActivation,
}: {
  u: StaffUser;
  roles: AssignableRole[];
  onSave: (u: StaffUser, patch: Partial<StaffUser>) => void;
  onDelete: (u: StaffUser) => void;
  onResendActivation: (u: StaffUser) => void;
}) {
  const [username, setUsername] = useState(u.username);
  const [role, setRole] = useState(u.role);
  const [email, setEmail] = useState(u.email);
  // Dua ketukan untuk menghapus. Tombolnya duduk bersebelahan dengan Simpan,
  // dan yang satu ini tidak bisa dibatalkan.
  const [confirming, setConfirming] = useState(false);

  const changed = username !== u.username || role !== u.role || email !== u.email;

  return (
    <tr className={u.active ? "" : "bg-jne-bg/40"}>
      <td className="px-4 py-2.5">
        <input className={cellCls} value={username} onChange={(e) => setUsername(e.target.value)} />
      </td>
      <td className="px-4 py-2.5">
        <select className={cellCls} value={role} onChange={(e) => setRole(e.target.value)}>
          {roles.map((r) => (
            <option key={r.role} value={r.role}>
              {r.label}
            </option>
          ))}
        </select>
      </td>
      <td className="px-4 py-2.5">
        <input className={cellCls} value={email} placeholder="—" onChange={(e) => setEmail(e.target.value)} />
      </td>
      <td className="px-4 py-2.5">
        {/* Nonaktif menang atas belum aktivasi: akun yang dimatikan superadmin
            tetap tidak bisa masuk sekalipun tautannya dibuka. */}
        <span
          className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${
            !u.active
              ? "bg-zinc-100 text-zinc-500"
              : u.activated
                ? "bg-success-50 text-success-700"
                : "bg-warning-50 text-warning-700"
          }`}
        >
          {!u.active ? "Nonaktif" : u.activated ? "Aktif" : "Menunggu aktivasi"}
        </span>
      </td>
      <td className="whitespace-nowrap px-4 py-2.5 text-right">
        {!u.activated && (
          <button
            type="button"
            disabled={changed}
            title={changed ? "Simpan perubahan email lebih dulu" : "Kirim tautan aktivasi baru ke email akun ini"}
            onClick={() => onResendActivation(u)}
            className="mr-2 rounded-lg border border-warning-200 px-3 py-1.5 text-xs font-semibold text-warning-700 transition-all hover:bg-warning-50 disabled:opacity-30"
          >
            Kirim ulang aktivasi
          </button>
        )}
        <button
          type="button"
          disabled={!changed}
          onClick={() => onSave(u, { username, role, email })}
          className="rounded-lg bg-jne-navy px-3 py-1.5 text-xs font-bold text-white transition-all hover:bg-jne-navy/90 disabled:opacity-30"
        >
          Simpan
        </button>
        <button
          type="button"
          onClick={() => onSave(u, { active: !u.active })}
          className="ml-2 rounded-lg border border-jne-border px-3 py-1.5 text-xs font-semibold text-zinc-600 transition-all hover:bg-jne-bg"
        >
          {u.active ? "Nonaktifkan" : "Aktifkan"}
        </button>
        {confirming ? (
          <>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                onDelete(u);
              }}
              className="ml-2 rounded-lg bg-jne-red px-3 py-1.5 text-xs font-bold text-white transition-all hover:bg-jne-red-dark"
            >
              Ya, hapus
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="ml-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-zinc-500 hover:text-jne-navy"
            >
              Batal
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="ml-2 rounded-lg border border-danger-200 px-3 py-1.5 text-xs font-semibold text-jne-red transition-all hover:bg-danger-50"
          >
            Hapus
          </button>
        )}
      </td>
    </tr>
  );
}

function AddUserForm({
  roles,
  onCancel,
  onDone,
  onExpired,
}: {
  roles: AssignableRole[];
  onCancel: () => void;
  onDone: (message: string) => void;
  onExpired: () => void;
}) {
  const [username, setUsername] = useState("");
  const [role, setRole] = useState(roles[0]?.role ?? "admin");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const d = await adminJson<{ message: string }>("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, role, email }),
      });
      onDone(d.message);
    } catch (e) {
      if (isSessionExpired(e)) return onExpired();
      setError(e instanceof Error ? e.message : "Gagal membuat akun");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-4 rounded-2xl border border-jne-border bg-white p-4 shadow-sm">
      <p className="text-sm font-bold text-jne-navy">Akun Baru</p>
      <p className="mb-3 mt-1 text-xs leading-relaxed text-zinc-500">
        Password awal diisi otomatis dengan password default. Tautan aktivasi dan password tersebut dikirim ke email
        di bawah; pemiliknya baru bisa masuk setelah aktivasi, lalu wajib membuat password sendiri.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Username">
          <input className={cellCls} value={username} onChange={(e) => setUsername(e.target.value)} />
        </Field>
        <Field label="Role">
          <select className={cellCls} value={role} onChange={(e) => setRole(e.target.value)}>
            {roles.map((r) => (
              <option key={r.role} value={r.role}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Email">
          <input
            type="email"
            className={cellCls}
            value={email}
            placeholder="nama@jne.co.id"
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
      </div>

      {error && <p className="mt-2 text-xs font-semibold text-jne-red">{error}</p>}

      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-jne-border px-4 py-2 text-xs font-semibold text-zinc-500 transition-all hover:bg-jne-bg"
        >
          Batal
        </button>
        <button
          type="button"
          disabled={busy || !username.trim() || !email.trim()}
          onClick={() => void submit()}
          className="rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-40"
        >
          {busy ? "Menyimpan…" : "Buat Akun & Kirim Aktivasi"}
        </button>
      </div>
    </div>
  );
}

// ================= Potongan kecil =================

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-zinc-400">{label}</span>
      {children}
    </label>
  );
}

function Note({ note }: { note: { ok: boolean; text: string } | null }) {
  if (!note) return null;
  return (
    <div
      className={`mb-3 rounded-xl border px-4 py-2.5 text-sm font-medium ${
        note.ok ? "border-success-200 bg-success-50 text-success-800" : "border-danger-200 bg-danger-50 text-jne-red"
      }`}
    >
      {note.text}
    </div>
  );
}

const cellCls =
  "w-full rounded-lg border border-jne-border bg-white px-2.5 py-1.5 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";
