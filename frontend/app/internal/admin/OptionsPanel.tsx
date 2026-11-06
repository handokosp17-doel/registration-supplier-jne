"use client";

// Tab "Dropdown" pada layar superadmin: isi seluruh dropdown formulir selain
// data pajak — bank, mata uang, negara, jenis usaha, jenis alamat, tipe kontak,
// jenis dokumen, dan wilayah.
//
// Tiga batas yang dijaga backend (internal/options) dan dijelaskan di layar:
//
//   • Kode tidak bisa diubah. Yang tersimpan pada vendor adalah kodenya, jadi
//     mengubahnya membuat data lama menunjuk sesuatu yang tidak ada.
//   • Pilihan yang dipakai aturan aplikasi (Indonesia, Rupiah, Head Office,
//     dokumen bawaan) dikunci — tidak bisa dinonaktifkan atau dihapus.
//   • Wilayah yang masih punya anak tidak bisa dihapus, hanya dinonaktifkan.
//
// Wilayah dibuka per induk (provinsi → kota → kecamatan), bukan sekaligus:
// kelurahan/desa saja 83 ribu baris.

import { useCallback, useEffect, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import { forgetOptions, OptionList } from "@/lib/options";

interface ListInfo {
  key: OptionList;
  label: string;
  parent?: OptionList;
  code_label: string;
  name_is_code?: boolean;
  total: number;
  inactive: number;
}

interface AdminOption {
  id: number;
  code: string;
  name: string;
  parent_code: string;
  sort_order: number;
  active: boolean;
  locked: boolean;
}

interface ListPage {
  options: AdminOption[];
  total: number;
  truncated: boolean;
}

type NoteState = { ok: boolean; text: string } | null;

/** Rantai induk sebuah daftar wilayah, dari yang teratas. */
function ancestorsOf(lists: ListInfo[], key: OptionList): ListInfo[] {
  const out: ListInfo[] = [];
  let cur = lists.find((l) => l.key === key);
  while (cur?.parent) {
    const parent = lists.find((l) => l.key === cur!.parent);
    if (!parent) break;
    out.unshift(parent);
    cur = parent;
  }
  return out;
}

export default function OptionsPanel({ onExpired }: { onExpired: () => void }) {
  const [lists, setLists] = useState<ListInfo[]>([]);
  const [active, setActive] = useState<OptionList>("bank");
  // Kode induk terpilih per daftar induk: { province: "32", city: "32.04" }.
  const [parents, setParents] = useState<Partial<Record<OptionList, string>>>({});
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState<ListPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<NoteState>(null);
  const [adding, setAdding] = useState(false);

  const info = lists.find((l) => l.key === active);
  const parentCode = info?.parent ? (parents[info.parent] ?? "") : "";

  const fail = useCallback(
    (e: unknown, fallback: string) => {
      if (isSessionExpired(e)) return onExpired();
      setNote({ ok: false, text: e instanceof Error ? e.message : fallback });
    },
    [onExpired]
  );

  const loadLists = useCallback(() => {
    adminJson<ListInfo[]>("/api/admin/options")
      .then(setLists)
      .catch((e) => fail(e, "Gagal memuat daftar dropdown"));
  }, [fail]);

  useEffect(loadLists, [loadLists]);

  const load = useCallback(() => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (parentCode) qs.set("parent", parentCode);
    if (search) qs.set("q", search);
    adminJson<ListPage>(`/api/admin/options/${active}?${qs}`)
      .then(setPage)
      .catch((e) => fail(e, "Gagal memuat pilihan"))
      .finally(() => setLoading(false));
  }, [active, parentCode, search, fail]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  const pickList = (key: OptionList) => {
    setActive(key);
    setQuery("");
    setSearch("");
    setAdding(false);
    setNote(null);
  };

  /** Ganti induk; pilihan tingkat di bawahnya ikut dikosongkan. */
  const pickParent = (key: OptionList, code: string) => {
    setParents((p) => {
      const next = { ...p, [key]: code };
      let child = lists.find((l) => l.parent === key);
      while (child) {
        delete next[child.key];
        const k: OptionList = child.key;
        child = lists.find((l) => l.parent === k);
      }
      return next;
    });
  };

  const send = async (path: string, method: string, body?: unknown) => {
    setNote(null);
    try {
      const d = await adminJson<{ message: string }>(`/api/admin/options/${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      setNote({ ok: true, text: d.message });
      forgetOptions(active);
      load();
      loadLists();
      return true;
    } catch (e) {
      fail(e, "Gagal menyimpan");
      return false;
    }
  };

  const ancestors = info ? ancestorsOf(lists, info.key) : [];
  const parentMissing = !!info?.parent && !parentCode;

  return (
    <section>
      <p className="mb-3 max-w-3xl text-xs leading-relaxed text-zinc-500">
        Isi dropdown formulir supplier, form perbaikan, dan impor. Perubahan berlaku tanpa deployment. Kode tidak bisa
        diubah karena kodenya yang tersimpan pada vendor — <span className="font-semibold text-jne-navy">nonaktifkan</span>{" "}
        pilihan yang tidak dipakai lagi: ia hilang dari formulir, registrasi lama tetap terbaca. Pilihan bertanda{" "}
        <LockBadge /> dipakai langsung oleh aturan aplikasi.
      </p>

      <div className="mb-4 flex flex-wrap gap-1.5">
        {lists.map((l) => (
          <button
            key={l.key}
            type="button"
            onClick={() => pickList(l.key)}
            aria-pressed={active === l.key}
            className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition-all ${
              active === l.key
                ? "bg-jne-navy text-white shadow-sm"
                : "border border-jne-border bg-white text-zinc-500 hover:bg-jne-bg hover:text-jne-navy"
            }`}
          >
            {l.label}
            <span className={`ml-1.5 font-semibold ${active === l.key ? "text-white/70" : "text-zinc-400"}`}>
              {l.total.toLocaleString("id-ID")}
            </span>
          </button>
        ))}
      </div>

      {info && (
        <>
          {ancestors.length > 0 && (
            <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {ancestors.map((a, i) => {
                const upper = i === 0 ? "" : (parents[ancestors[i - 1].key] ?? "");
                return (
                  <ParentPicker
                    key={a.key}
                    list={a}
                    parent={upper}
                    disabled={i > 0 && !upper}
                    value={parents[a.key] ?? ""}
                    onPick={(code) => pickParent(a.key, code)}
                    onError={(e) => fail(e, "Gagal memuat " + a.label)}
                  />
                );
              })}
            </div>
          )}

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <form
              className="flex min-w-0 flex-1 gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setSearch(query.trim());
              }}
            >
              <input
                className={`${cellCls} max-w-sm`}
                value={query}
                placeholder={`Cari ${info.label.toLowerCase()}…`}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button
                type="submit"
                className="rounded-lg border border-jne-border bg-white px-3 py-1.5 text-xs font-semibold text-zinc-600 transition-all hover:bg-jne-bg"
              >
                Cari
              </button>
            </form>
            <button
              type="button"
              disabled={parentMissing}
              title={parentMissing ? `Pilih ${ancestors.at(-1)?.label ?? "induk"} dulu` : undefined}
              onClick={() => setAdding((v) => !v)}
              className="shrink-0 rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-40"
            >
              {adding ? "Tutup" : `+ Tambah ${info.label}`}
            </button>
          </div>

          <NoteBar note={note} />

          {adding && (
            <AddForm
              info={info}
              parentCode={parentCode}
              onCancel={() => setAdding(false)}
              onSave={async (body) => {
                const ok = await send(info.key, "POST", body);
                if (ok) setAdding(false);
              }}
            />
          )}

          <div className="overflow-x-auto rounded-2xl border border-jne-border bg-white shadow-sm">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-jne-border bg-jne-bg/70 text-[10.5px] uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-4 py-3 font-bold">{info.code_label}</th>
                  {!info.name_is_code && <th className="px-4 py-3 font-bold">Nama</th>}
                  <th className="w-24 px-4 py-3 font-bold">Urutan</th>
                  <th className="px-4 py-3 font-bold">Status</th>
                  <th className="px-4 py-3 font-bold"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-jne-border/60">
                {parentMissing && !search ? (
                  <EmptyRow info={info}>
                    Pilih {ancestors.at(-1)?.label} dulu, atau cari langsung menurut nama atau kode.
                  </EmptyRow>
                ) : loading ? (
                  <EmptyRow info={info}>Memuat…</EmptyRow>
                ) : !page || page.options.length === 0 ? (
                  <EmptyRow info={info}>{search ? "Tidak ada yang cocok." : "Daftar ini masih kosong."}</EmptyRow>
                ) : (
                  page.options.map((o) => (
                    <OptionRow
                      key={o.id}
                      o={o}
                      info={info}
                      onSave={(body) => send(`${info.key}/${o.id}`, "PUT", body)}
                      onDelete={() => send(`${info.key}/${o.id}`, "DELETE")}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
          {page?.truncated && (
            <p className="mt-2 text-[11px] text-zinc-400">
              Menampilkan {page.options.length} dari {page.total.toLocaleString("id-ID")} — persempit dengan pencarian.
            </p>
          )}
        </>
      )}
    </section>
  );
}

// ================= Pemilih induk wilayah =================

function ParentPicker({
  list,
  parent,
  disabled,
  value,
  onPick,
  onError,
}: {
  list: ListInfo;
  parent: string;
  disabled: boolean;
  value: string;
  onPick: (code: string) => void;
  onError: (e: unknown) => void;
}) {
  // Daftarnya disimpan bersama induknya, supaya daftar induk lama tidak
  // sempat tampil saat induknya berganti.
  const [loaded, setLoaded] = useState<{ parent: string; options: AdminOption[] }>({ parent: "", options: [] });

  useEffect(() => {
    if (disabled) return;
    let alive = true;
    const qs = parent ? `?parent=${encodeURIComponent(parent)}` : "";
    adminJson<ListPage>(`/api/admin/options/${list.key}${qs}`)
      .then((d) => alive && setLoaded({ parent, options: d.options }))
      .catch((e) => alive && onError(e));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.key, parent, disabled]);

  const options = !disabled && loaded.parent === parent ? loaded.options : [];

  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-zinc-400">{list.label}</span>
      <SearchableSelect
        options={options.map((o) => ({ value: o.code, label: `${o.name}${o.active ? "" : " (nonaktif)"}` }))}
        selected={value}
        onSelect={onPick}
        placeholder={disabled ? "Pilih tingkat di atasnya dulu" : `Pilih ${list.label}`}
        disabled={disabled}
      />
    </label>
  );
}

// ================= Tambah =================

function AddForm({
  info,
  parentCode,
  onCancel,
  onSave,
}: {
  info: ListInfo;
  parentCode: string;
  onCancel: () => void;
  onSave: (body: { code: string; name: string; parent_code: string }) => Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const wilayah = !!info.parent || info.key === "province";

  const submit = async () => {
    setBusy(true);
    await onSave({ code, name: info.name_is_code ? code : name, parent_code: parentCode });
    setBusy(false);
  };

  const ready = info.name_is_code ? code.trim() !== "" : name.trim() !== "" && (!!info.parent || code.trim() !== "");

  return (
    <div className="mb-4 rounded-2xl border border-jne-border bg-white p-4 shadow-sm">
      <p className="text-sm font-bold text-jne-navy">{info.label} Baru</p>
      <p className="mb-3 mt-1 text-xs leading-relaxed text-zinc-500">
        {info.name_is_code
          ? "Nilai ini yang tersimpan pada vendor dan tampil di formulir, jadi ditulis persis seperti yang dimaksud."
          : wilayah && info.parent
            ? `Kode boleh dikosongkan — dibuat berurutan dari kode induknya (${parentCode}.…). Yang tersimpan pada vendor adalah namanya.`
            : "Kode tidak bisa diubah setelah disimpan; nama bisa diperbaiki kapan saja."}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={info.code_label}>
          <input
            className={cellCls}
            value={code}
            placeholder={info.parent ? "otomatis" : ""}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
        {!info.name_is_code && (
          <Field label="Nama">
            <input className={cellCls} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
      </div>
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
          disabled={busy || !ready}
          onClick={() => void submit()}
          className="rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-40"
        >
          {busy ? "Menyimpan…" : "Tambah"}
        </button>
      </div>
    </div>
  );
}

// ================= Satu baris =================

function OptionRow({
  o,
  info,
  onSave,
  onDelete,
}: {
  o: AdminOption;
  info: ListInfo;
  onSave: (body: { name?: string; sort_order?: number; active?: boolean }) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const [name, setName] = useState(o.name);
  const [sort, setSort] = useState(String(o.sort_order));
  // Dua ketukan untuk menghapus, sama dengan tab Pengguna.
  const [confirming, setConfirming] = useState(false);

  const sortNum = Number.parseInt(sort, 10);
  const changed = (!info.name_is_code && name.trim() !== o.name) || (Number.isFinite(sortNum) && sortNum !== o.sort_order);

  return (
    <tr className={o.active ? "" : "bg-jne-bg/40"}>
      <td className="px-4 py-2.5 font-mono text-xs text-zinc-600">
        <span className="break-all">{o.code}</span>
        {o.locked && (
          <span className="ml-2 align-middle">
            <LockBadge />
          </span>
        )}
      </td>
      {!info.name_is_code && (
        <td className="px-4 py-2.5">
          <input className={cellCls} value={name} onChange={(e) => setName(e.target.value)} />
        </td>
      )}
      <td className="px-4 py-2.5">
        <input className={cellCls} inputMode="numeric" value={sort} onChange={(e) => setSort(e.target.value)} />
      </td>
      <td className="px-4 py-2.5">
        <span
          className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${
            o.active ? "bg-success-50 text-success-700" : "bg-zinc-100 text-zinc-500"
          }`}
        >
          {o.active ? "Aktif" : "Nonaktif"}
        </span>
      </td>
      <td className="whitespace-nowrap px-4 py-2.5 text-right">
        <button
          type="button"
          disabled={!changed}
          onClick={() => void onSave({ name: name.trim(), sort_order: Number.isFinite(sortNum) ? sortNum : undefined })}
          className="rounded-lg bg-jne-navy px-3 py-1.5 text-xs font-bold text-white transition-all hover:bg-jne-navy/90 disabled:opacity-30"
        >
          Simpan
        </button>
        {!o.locked && (
          <button
            type="button"
            onClick={() => void onSave({ active: !o.active })}
            className="ml-2 rounded-lg border border-jne-border px-3 py-1.5 text-xs font-semibold text-zinc-600 transition-all hover:bg-jne-bg"
          >
            {o.active ? "Nonaktifkan" : "Aktifkan"}
          </button>
        )}
        {!o.locked &&
          (confirming ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setConfirming(false);
                  void onDelete();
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
          ))}
      </td>
    </tr>
  );
}

// ================= Potongan kecil =================

function EmptyRow({ info, children }: { info: ListInfo; children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={info.name_is_code ? 4 : 5} className="px-4 py-10 text-center text-zinc-400">
        {children}
      </td>
    </tr>
  );
}

function LockBadge() {
  return (
    <span
      title="Dipakai langsung oleh aturan aplikasi — tidak bisa dinonaktifkan atau dihapus"
      className="inline-flex rounded-full bg-warning-50 px-2 py-0.5 text-[10px] font-bold text-warning-700"
    >
      Terkunci
    </span>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-zinc-400">{label}</span>
      {children}
    </label>
  );
}

function NoteBar({ note }: { note: NoteState }) {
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
