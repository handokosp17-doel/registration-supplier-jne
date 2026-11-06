"use client";

// Role & Akses: role staf dan field ownership.
//
// Bentuknya meniru tabel role yang disusun tim Procurement (Suggest role.xlsx):
// satu baris per role — Role (PIC / Head Department), Position (tim),
// Responsibility (tanggung jawab), Field ownership (data yang dipegang timnya).
// Superadmin bisa menambah role, mengubah tanggung jawabnya, dan memindahkan
// pemilik data antar tim.
//
// Field ownership dimiliki TIM, bukan role: PIC Tax dan Head Tax memegang data
// yang sama. Karena itu kolomnya di tabel role hanya ringkasan, dan
// pengubahnya satu tabel tersendiri di bawah.
//
// Semua yang di sini hanya tampilan. Server memeriksa ulang setiap isian, dan
// tanggung jawab sebuah role diperiksa di setiap request yang memakainya.

import { useCallback, useEffect, useMemo, useState } from "react";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import { Permission } from "@/lib/types";
import ConfirmDialog from "@/components/ConfirmDialog";

interface RoleDef {
  key: string;
  name: string;
  level: "pic" | "head";
  level_label: string;
  department: string;
  department_label: string;
  permissions: Permission[];
  builtin: boolean;
  users: number;
}

interface PermissionDef {
  key: Permission;
  label: string;
  hint: string;
}

interface Department {
  key: string;
  label: string;
  scope: string;
  scope_label: string;
}

interface RolesResponse {
  roles: RoleDef[];
  permissions: PermissionDef[];
  departments: Department[];
  levels: { key: "pic" | "head"; label: string }[];
  admin_users: number;
}

interface OwnershipItem {
  key: string;
  label: string;
  group: string;
  default_scope: string;
  scope: string;
}

interface OwnershipResponse {
  items: OwnershipItem[];
  departments: Department[];
}

interface Draft {
  name: string;
  level: "pic" | "head";
  department: string;
  permissions: Permission[];
}

type Note = { ok: boolean; text: string } | null;

export default function RolesPanel({ onExpired }: { onExpired: () => void }) {
  const [data, setData] = useState<RolesResponse | null>(null);
  const [ownership, setOwnership] = useState<OwnershipResponse | null>(null);
  const [note, setNote] = useState<Note>(null);
  // Key role yang sedang diubah, "new" untuk role baru, null bila tidak ada.
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<RoleDef | null>(null);

  const fail = useCallback(
    (e: unknown, fallback: string) => {
      if (isSessionExpired(e)) return onExpired();
      setNote({ ok: false, text: e instanceof Error ? e.message : fallback });
    },
    [onExpired],
  );

  const load = useCallback(() => {
    Promise.all([
      adminJson<RolesResponse>("/api/admin/roles"),
      adminJson<OwnershipResponse>("/api/admin/field-ownership"),
    ])
      .then(([r, o]) => {
        setData(r);
        setOwnership(o);
      })
      .catch((e) => fail(e, "Gagal memuat role"));
  }, [fail]);

  useEffect(load, [load]);

  const saveRole = async (key: string | null, draft: Draft) => {
    setNote(null);
    try {
      const init = (method: string) => ({
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const d = key
        ? await adminJson<{ message: string }>(`/api/admin/roles/${key}`, init("PUT"))
        : await adminJson<{ message: string }>("/api/admin/roles", init("POST"));
      setNote({ ok: true, text: d.message });
      setEditing(null);
      load();
    } catch (e) {
      fail(e, "Gagal menyimpan role");
    }
  };

  const removeRole = async (r: RoleDef) => {
    setRemoving(null);
    setNote(null);
    try {
      const d = await adminJson<{ message: string }>(`/api/admin/roles/${r.key}`, { method: "DELETE" });
      setNote({ ok: true, text: d.message });
      load();
    } catch (e) {
      fail(e, "Gagal menghapus role");
    }
  };

  // Ringkasan field ownership per tim, untuk kolom terakhir tabel role.
  const ownedBy = useMemo(() => {
    const out: Record<string, OwnershipItem[]> = {};
    for (const it of ownership?.items ?? []) {
      const dept = ownership?.departments.find((d) => d.scope === it.scope)?.key ?? "";
      (out[dept] ??= []).push(it);
    }
    return out;
  }, [ownership]);

  if (!data) {
    return note ? <NoteBar note={note} /> : <p className="text-sm text-zinc-400">Memuat…</p>;
  }

  return (
    <div className="space-y-8">
      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-3xl">
            <h2 className="text-sm font-bold text-jne-navy">Role &amp; Tanggung Jawab</h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              Setiap akun memakai satu role. Role menentukan timnya — data yang ia verifikasi dan boleh ia edit —
              serta tanggung jawab yang boleh ia jalankan. Edit Internal dari PIC berlaku setelah disetujui akun
              ber-tanggung jawab <span className="font-semibold text-jne-navy">Approve Edit Internal</span> di tim
              yang sama. Perubahan berlaku langsung untuk semua akun ber-role itu.
            </p>
          </div>
          {editing !== "new" && (
            <button
              type="button"
              onClick={() => setEditing("new")}
              className="shrink-0 rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark"
            >
              + Tambah Role
            </button>
          )}
        </div>

        {note && <NoteBar note={note} />}

        {editing === "new" && (
          <RoleForm
            title="Role Baru"
            data={data}
            initial={{ name: "", level: "pic", department: data.departments[0]?.key ?? "", permissions: ["verify"] }}
            onCancel={() => setEditing(null)}
            onSave={(d) => saveRole(null, d)}
          />
        )}

        <div className="overflow-x-auto rounded-2xl border border-jne-border bg-white shadow-sm">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="border-b border-jne-border bg-jne-bg/70 text-[10.5px] uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-bold">Role</th>
                <th className="px-4 py-3 font-bold">Position</th>
                <th className="px-4 py-3 font-bold">Responsibility</th>
                <th className="px-4 py-3 font-bold">Field Ownership</th>
                <th className="px-4 py-3 font-bold">Akun</th>
                <th className="px-4 py-3 font-bold"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-jne-border/60 align-top">
              {data.roles.map((r) =>
                editing === r.key ? (
                  <tr key={r.key}>
                    <td colSpan={6} className="p-3">
                      <RoleForm
                        title={`Ubah ${r.name}`}
                        data={data}
                        builtin={r.builtin}
                        initial={{ name: r.name, level: r.level, department: r.department, permissions: r.permissions }}
                        onCancel={() => setEditing(null)}
                        onSave={(d) => saveRole(r.key, d)}
                      />
                    </td>
                  </tr>
                ) : (
                  <tr key={r.key}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-jne-navy">{r.name}</p>
                      <p className="text-[11px] text-zinc-400">
                        {r.level_label}
                        {r.builtin && " · bawaan"}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-zinc-700">{r.department_label}</td>
                    <td className="px-4 py-3">
                      {r.permissions.length === 0 ? (
                        <span className="text-xs text-zinc-400">—</span>
                      ) : (
                        <ul className="space-y-0.5 text-xs text-zinc-700">
                          {r.permissions.map((p) => (
                            <li key={p}>{data.permissions.find((x) => x.key === p)?.label ?? p}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <OwnershipSummary items={ownedBy[r.department] ?? []} />
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600">{r.users}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditing(r.key)}
                          className="rounded-lg border border-jne-border bg-white px-3 py-1.5 text-xs font-semibold text-zinc-600 transition-all hover:bg-jne-bg"
                        >
                          Ubah
                        </button>
                        {!r.builtin && (
                          <button
                            type="button"
                            onClick={() => setRemoving(r)}
                            disabled={r.users > 0}
                            title={r.users > 0 ? "Pindahkan akunnya ke role lain dulu" : "Hapus role ini"}
                            className="rounded-lg border border-danger-200 bg-white px-3 py-1.5 text-xs font-semibold text-jne-red transition-all hover:bg-danger-50 disabled:opacity-40"
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ),
              )}
              <tr className="bg-jne-bg/40">
                <td className="px-4 py-3">
                  <p className="font-semibold text-jne-navy">Admin</p>
                  <p className="text-[11px] text-zinc-400">Superadmin · bawaan</p>
                </td>
                <td className="px-4 py-3 text-zinc-700">Semua tim</td>
                <td className="px-4 py-3 text-xs text-zinc-700">
                  Semua tanggung jawab, ditambah Pengaturan (akun, role, data pajak, dropdown, audit log). Edit-nya
                  langsung berlaku.
                </td>
                <td className="px-4 py-3 text-xs text-zinc-500">Semua data</td>
                <td className="px-4 py-3 text-xs text-zinc-600">{data.admin_users}</td>
                <td className="px-4 py-3" />
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {ownership && (
        <OwnershipEditor
          data={ownership}
          onSaved={(text) => {
            setNote({ ok: true, text });
            load();
          }}
          onError={(e) => fail(e, "Gagal menyimpan field ownership")}
        />
      )}

      <ConfirmDialog
        open={removing !== null}
        tone="danger"
        title="Hapus role?"
        description="Role ini belum dipakai akun mana pun. Menghapusnya tidak bisa dibatalkan."
        highlight={removing?.name}
        confirmLabel="Hapus"
        onConfirm={() => removing && removeRole(removing)}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

function NoteBar({ note }: { note: NonNullable<Note> }) {
  return (
    <p
      className={`mb-3 rounded-lg border px-3 py-2 text-xs font-medium ${
        note.ok ? "border-success-200 bg-success-50 text-success-800" : "border-danger-200 bg-danger-50 text-jne-red"
      }`}
    >
      {note.text}
    </p>
  );
}

/** Ringkasan data yang dipegang satu tim: jumlah per kelompok. */
function OwnershipSummary({ items }: { items: OwnershipItem[] }) {
  if (items.length === 0) return <span className="text-xs text-zinc-400">—</span>;
  const groups: { group: string; labels: string[] }[] = [];
  for (const it of items) {
    let g = groups.find((x) => x.group === it.group);
    if (!g) groups.push((g = { group: it.group, labels: [] }));
    g.labels.push(it.label);
  }
  return (
    <ul className="space-y-0.5 text-xs text-zinc-700">
      {groups.map((g) => (
        <li key={g.group} title={g.labels.join(", ")}>
          <span className="font-semibold">{g.group}</span>
          <span className="text-zinc-400"> · {g.labels.length}</span>
        </li>
      ))}
    </ul>
  );
}

function RoleForm({
  title,
  data,
  initial,
  builtin,
  onCancel,
  onSave,
}: {
  title: string;
  data: RolesResponse;
  initial: Draft;
  builtin?: boolean;
  onCancel: () => void;
  onSave: (d: Draft) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);

  const toggle = (p: Permission) =>
    setDraft((d) => ({
      ...d,
      permissions: d.permissions.includes(p) ? d.permissions.filter((x) => x !== p) : [...d.permissions, p],
    }));

  const submit = async () => {
    setBusy(true);
    await onSave(draft);
    setBusy(false);
  };

  return (
    <div className="mb-4 rounded-2xl border border-jne-border bg-white p-4 shadow-sm">
      <p className="text-sm font-bold text-jne-navy">{title}</p>
      {builtin && (
        <p className="mt-1 text-xs text-zinc-500">
          Role bawaan: tingkatan dan timnya tetap. Nama dan tanggung jawabnya bisa diubah.
        </p>
      )}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-zinc-400">Nama Role</span>
          <input
            className={inputCls}
            value={draft.name}
            maxLength={80}
            placeholder="mis. Head Department Tax"
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-zinc-400">Role</span>
          <select
            className={inputCls}
            value={draft.level}
            disabled={builtin}
            onChange={(e) => setDraft({ ...draft, level: e.target.value as Draft["level"] })}
          >
            {data.levels.map((l) => (
              <option key={l.key} value={l.key}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-zinc-400">Position (Tim)</span>
          <select
            className={inputCls}
            value={draft.department}
            disabled={builtin}
            onChange={(e) => setDraft({ ...draft, department: e.target.value })}
          >
            {data.departments.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label} — {d.scope_label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="mb-1.5 mt-4 text-[10px] font-bold uppercase tracking-wide text-zinc-400">Responsibility</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {data.permissions.map((p) => (
          <label
            key={p.key}
            className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 transition-all ${
              draft.permissions.includes(p.key) ? "border-jne-navy/40 bg-jne-bg" : "border-jne-border bg-white"
            }`}
          >
            <input
              type="checkbox"
              className="mt-0.5 h-3.5 w-3.5 accent-jne-navy"
              checked={draft.permissions.includes(p.key)}
              onChange={() => toggle(p.key)}
            />
            <span>
              <span className="block text-xs font-semibold text-zinc-800">{p.label}</span>
              <span className="block text-[11px] leading-snug text-zinc-500">{p.hint}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-jne-border px-4 py-2 text-xs font-semibold text-zinc-500 transition-all hover:bg-jne-bg"
        >
          Batal
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={busy || !draft.name.trim()}
          className="rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-40"
        >
          {busy ? "Menyimpan…" : "Simpan"}
        </button>
      </div>
    </div>
  );
}

/**
 * Pemilik setiap data, satu pilihan tim per baris. Yang disimpan hanya baris
 * yang diubah; baris yang dikembalikan ke bawaannya ikut terkirim supaya
 * pemindahannya dicabut.
 */
function OwnershipEditor({
  data,
  onSaved,
  onError,
}: {
  data: OwnershipResponse;
  onSaved: (message: string) => void;
  onError: (e: unknown) => void;
}) {
  const deptOfScope = useCallback(
    (scope: string) => data.departments.find((d) => d.scope === scope)?.key ?? "",
    [data.departments],
  );
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");

  const current = (it: OwnershipItem) => choice[it.key] ?? deptOfScope(it.scope);
  const dirty = Object.entries(choice).filter(([k, v]) => {
    const it = data.items.find((x) => x.key === k);
    return it && v !== deptOfScope(it.scope);
  });

  const groups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const out: { group: string; items: OwnershipItem[] }[] = [];
    for (const it of data.items) {
      if (q && !it.label.toLowerCase().includes(q) && !it.group.toLowerCase().includes(q)) continue;
      let g = out.find((x) => x.group === it.group);
      if (!g) out.push((g = { group: it.group, items: [] }));
      g.items.push(it);
    }
    return out;
  }, [data.items, filter]);

  const save = async () => {
    setBusy(true);
    try {
      const d = await adminJson<{ message: string }>("/api/admin/field-ownership", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: Object.fromEntries(dirty) }),
      });
      setChoice({});
      onSaved(d.message);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-3xl">
          <h2 className="text-sm font-bold text-jne-navy">Field Ownership</h2>
          <p className="mt-1 text-xs leading-relaxed text-zinc-500">
            Tim pemilik setiap data: tim itulah yang memverifikasinya dan boleh mengeditnya. Berlaku untuk PIC dan Head
            tim yang sama. Keputusan verifikasi yang sudah diberikan tidak berubah saat pemiliknya dipindahkan.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            className={`${inputCls} w-48`}
            placeholder="Cari data…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <button
            type="button"
            onClick={save}
            disabled={busy || dirty.length === 0}
            className="shrink-0 rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-40"
          >
            {busy ? "Menyimpan…" : dirty.length > 0 ? `Simpan ${dirty.length} perubahan` : "Simpan"}
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
        {groups.map((g) => (
          <div key={g.group}>
            <p className="border-b border-jne-border bg-jne-bg/70 px-4 py-2 text-[10.5px] font-bold uppercase tracking-wide text-zinc-500">
              {g.group}
            </p>
            <ul className="divide-y divide-jne-border/60">
              {g.items.map((it) => {
                const value = current(it);
                const def = deptOfScope(it.default_scope);
                const moved = value !== def;
                return (
                  <li key={it.key} className="flex flex-wrap items-center gap-3 px-4 py-2">
                    <span className="min-w-0 flex-1 text-sm text-zinc-800">
                      {it.label}
                      {moved && (
                        <span className="ml-2 rounded bg-warning-100 px-1.5 py-0.5 text-[10px] font-bold text-warning-900">
                          bawaan: {data.departments.find((d) => d.key === def)?.label ?? def}
                        </span>
                      )}
                    </span>
                    <select
                      className={`${inputCls} w-40`}
                      value={value}
                      onChange={(e) => setChoice((c) => ({ ...c, [it.key]: e.target.value }))}
                    >
                      {data.departments.map((d) => (
                        <option key={d.key} value={d.key}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

const inputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2 text-xs text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20 disabled:bg-zinc-50 disabled:text-zinc-400";
