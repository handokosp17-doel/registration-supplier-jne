"use client";

// Tab "Data Pajak" pada layar superadmin.
//
// Bentuk pertamanya satu tabel datar berisi ~90 baris, masing-masing tujuh
// kotak isian kecil berdampingan. Dua hal langsung terasa: "Pekerjaan Kontru…"
// tidak bisa dibaca sampai habis karena kotaknya selebar 12 karakter, dan tidak
// ada cara melihat "apa saja yang ada di bawah Badan" selain menggulir sambil
// mengingat.
//
// Sekarang:
//
//   • Dikelompokkan dua tingkat — Subjek Pajak, lalu Kategori Objek — dan
//     keduanya bisa dibuka-tutup. Yang tertutup cuma menyisakan satu baris
//     berisi nama dan jumlah isinya.
//   • Barisnya berhenti menjadi formulir. Ia menjadi kalimat yang bisa dibaca
//     utuh; penyuntingannya dibuka lewat "Ubah" dan digelar sebagai panel
//     selebar layar, di mana setiap kolom punya ruang sungguhan.
//   • Dokumen wajib dipilih dari daftar, bukan diketik. Nama yang diketik bebas
//     tidak akan pernah cocok dengan dokumen yang benar-benar diminta formulir
//     supplier — satu salah ketik berarti supplier diberi tahu harus melampirkan
//     sesuatu yang tidak ada kotak unggahnya.

import { useCallback, useEffect, useMemo, useState } from "react";
import { PphReference, SpecialProvision } from "@/lib/types";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import { ALL_DOC_TYPES, joinDocs, parseDocs } from "@/lib/documentTypes";
import { useOptions } from "@/lib/options";

type Note = { ok: boolean; text: string } | null;

export default function TaxPanel({ onExpired }: { onExpired: () => void }) {
  const [refs, setRefs] = useState<PphReference[]>([]);
  const [provisions, setProvisions] = useState<SpecialProvision[]>([]);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<Note>(null);
  const [adding, setAdding] = useState(false);
  const [addingProvision, setAddingProvision] = useState(false);
  // Baris yang sedang diseret. null = tidak ada yang diseret.
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      adminJson<PphReference[]>("/api/admin/pph"),
      adminJson<SpecialProvision[]>("/api/admin/provisions"),
    ])
      .then(([p, s]) => {
        setRefs(p ?? []);
        setProvisions(s ?? []);
      })
      .catch((e) => {
        if (isSessionExpired(e)) return onExpired();
        setNote({ ok: false, text: e instanceof Error ? e.message : "Gagal memuat" });
      })
      .finally(() => setLoading(false));
  }, [onExpired]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  // Jalurnya dirakit di sini supaya alamat "/api/..." hanya muncul satu kali,
  // langsung menempel pada adminJson — satu-satunya pintu yang sudah melewati
  // apiUrl. Pemanggil cukup menyebut "pph" atau "provisions/12".
  const send = async (path: string, method: string, body: unknown) => {
    setNote(null);
    try {
      const d = await adminJson<{ message: string }>(`/api/admin/${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      setNote({ ok: true, text: d.message });
      load();
      return true;
    } catch (e) {
      if (isSessionExpired(e)) {
        onExpired();
        return false;
      }
      setNote({ ok: false, text: e instanceof Error ? e.message : "Gagal menyimpan" });
      return false;
    }
  };

  /**
   * Memindahkan satu Sertifikat Khusus ke posisi baru.
   *
   * Daftarnya disusun ulang di layar lebih dulu, lalu SELURUH urutan dikirim
   * dalam satu permintaan. Mengirimkannya sebagai satu PUT per baris yang
   * berubah berarti belasan kesempatan gagal di tengah, dan yang tertinggal
   * adalah urutan yang setengah berubah — keadaan yang tidak pernah diminta
   * siapa pun.
   */
  const pindahkan = async (tujuan: number) => {
    if (dragIndex === null || dragIndex === tujuan) return;
    const urut = [...provisions];
    const [diangkat] = urut.splice(dragIndex, 1);
    urut.splice(tujuan, 0, diangkat);
    setProvisions(urut);
    setDragIndex(null);
    await send("provisions/reorder", "POST", { ids: urut.map((p) => p.id) });
  };

  /**
   * Pengelompokan dua tingkat, urutannya mengikuti urutan kemunculan pertama.
   *
   * Bukan diurutkan abjad: urutan baris di tabel referensi mengikuti urutan
   * aturan pajaknya, dan mengurutkan ulang secara abjad akan memisahkan hal-hal
   * yang memang bertetangga karena satu pasal.
   */
  const grouped = useMemo(() => {
    const bySubject = new Map<string, Map<string, PphReference[]>>();
    for (const r of refs) {
      if (!bySubject.has(r.tax_category)) bySubject.set(r.tax_category, new Map());
      const byCategory = bySubject.get(r.tax_category)!;
      if (!byCategory.has(r.object_category)) byCategory.set(r.object_category, []);
      byCategory.get(r.object_category)!.push(r);
    }
    return bySubject;
  }, [refs]);

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-xs leading-relaxed text-zinc-500">
          Ini yang dilihat supplier di langkah <span className="font-semibold text-jne-navy">Objek Pajak</span>. Baris yang
          dinonaktifkan hilang dari pilihan supplier baru tetapi registrasi lama tetap terbaca dengan tarif yang berlaku saat
          itu. <span className="font-semibold text-jne-navy">Hapus</span> hanya bisa untuk baris yang belum pernah dipakai
          registrasi mana pun.
        </p>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="shrink-0 rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark"
        >
          {adding ? "Tutup" : "+ Tambah Objek Pajak"}
        </button>
      </div>

      <NoteBar note={note} />

      {adding && (
        <PphEditor
          value={emptyPph}
          title="Objek Pajak Baru"
          onCancel={() => setAdding(false)}
          onSave={async (body) => {
            const ok = await send("pph", "POST", body);
            if (ok) setAdding(false);
            return ok;
          }}
        />
      )}

      {loading ? (
        <p className="rounded-2xl border border-jne-border bg-white px-5 py-10 text-center text-sm text-zinc-400">Memuat…</p>
      ) : (
        <>
          <div className="flex flex-col gap-3">
            {Array.from(grouped.entries()).map(([subject, categories]) => (
              <SubjectGroup
                key={subject}
                subject={subject}
                categories={categories}
                onSave={(id, body) => send(`pph/${id}`, "PUT", body)}
                onDelete={(id) => send(`pph/${id}`, "DELETE", undefined)}
              />
            ))}
          </div>

          <div className="mb-3 mt-8 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-jne-navy">Sertifikat Khusus</h2>
              <p className="mt-1 max-w-3xl text-xs leading-relaxed text-zinc-500">
                Keadaan yang menggantikan tarif objek pajak — SKB, SKET, UMKM. Supplier memilihnya pada tiap objek
                pajak.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAddingProvision((v) => !v)}
              className="shrink-0 rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark"
            >
              {addingProvision ? "Tutup" : "+ Tambah Sertifikat Khusus"}
            </button>
          </div>

          {addingProvision && (
            <ProvisionEditor
              value={emptyProvision}
              title="Sertifikat Khusus Baru"
              onCancel={() => setAddingProvision(false)}
              onSave={async (body) => {
                const ok = await send("provisions", "POST", body);
                if (ok) setAddingProvision(false);
                return ok;
              }}
            />
          )}

          <p className="mb-2 text-[11px] text-zinc-400">
            Seret baris memakai pegangan <span className="font-bold text-zinc-500">⠿</span> untuk mengubah urutan tampilnya
            di formulir supplier.
          </p>
          <div className="flex flex-col gap-2">
            {provisions.map((p, i) => (
              <ProvisionCard
                key={p.id}
                p={p}
                index={i}
                dragging={dragIndex}
                onDragStart={() => setDragIndex(i)}
                onDragEnd={() => setDragIndex(null)}
                onDropAt={() => void pindahkan(i)}
                onSave={(body) => send(`provisions/${p.id}`, "PUT", body)}
                onDelete={() => send(`provisions/${p.id}`, "DELETE", undefined)}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// ================= Kelompok =================

function SubjectGroup({
  subject,
  categories,
  onSave,
  onDelete,
}: {
  subject: string;
  categories: Map<string, PphReference[]>;
  onSave: (id: number, body: PphReference) => Promise<boolean>;
  onDelete: (id: number) => Promise<boolean>;
}) {
  // Tertutup saat dibuka pertama kali. Layar yang membuka dengan sembilan puluh
  // baris terbentang adalah layar yang sama dengan sebelumnya.
  const [open, setOpen] = useState(false);
  const total = Array.from(categories.values()).reduce((n, rows) => n + rows.length, 0);
  const nonaktif = Array.from(categories.values())
    .flat()
    .filter((r) => !r.active).length;

  return (
    <div className="overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-jne-bg/60"
      >
        <Caret open={open} />
        <span className="text-sm font-bold text-jne-navy">{subject}</span>
        <span className="rounded-full bg-jne-navy/10 px-2 py-0.5 text-[11px] font-bold text-jne-navy">{total}</span>
        {nonaktif > 0 && (
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-bold text-zinc-500">
            {nonaktif} nonaktif
          </span>
        )}
        <span className="ml-auto text-[11px] text-zinc-400">{categories.size} kategori objek</span>
      </button>

      {open && (
        <div className="border-t border-jne-border/60 px-3 pb-3 pt-2">
          <div className="flex flex-col gap-2">
            {Array.from(categories.entries()).map(([category, rows]) => (
              <CategoryGroup key={category} category={category} rows={rows} onSave={onSave} onDelete={onDelete} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CategoryGroup({
  category,
  rows,
  onSave,
  onDelete,
}: {
  category: string;
  rows: PphReference[];
  onSave: (id: number, body: PphReference) => Promise<boolean>;
  onDelete: (id: number) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-xl border border-jne-border/70 bg-jne-bg/30">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-jne-bg/70"
      >
        <Caret open={open} small />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-jne-navy">{category}</span>
        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-zinc-500">{rows.length}</span>
      </button>

      {open && (
        <div className="flex flex-col gap-1.5 px-3 pb-3">
          {rows.map((r) => (
            <PphCard key={r.id} r={r} onSave={(body) => onSave(r.id, body)} onDelete={() => onDelete(r.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

// ================= Satu baris =================

function PphCard({
  r,
  onSave,
  onDelete,
}: {
  r: PphReference;
  onSave: (body: PphReference) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <PphEditor
        value={r}
        title={`Ubah — ${r.object_type || r.object_category}`}
        onCancel={() => setEditing(false)}
        onDelete={onDelete}
        onSave={async (body) => {
          const ok = await onSave({ ...body, id: r.id });
          if (ok) setEditing(false);
          return ok;
        }}
      />
    );
  }

  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3.5 py-2.5 ${
        r.active ? "border-jne-border bg-white" : "border-jne-border/60 bg-jne-bg/50"
      }`}
    >
      <div className="min-w-0 flex-1">
        {/* Nama lengkap, tidak dipotong: itu seluruh alasan baris ini berhenti
            menjadi deretan kotak isian. */}
        <p className={`text-sm font-semibold ${r.active ? "text-jne-navy" : "text-zinc-400"}`}>
          {r.object_type || <span className="text-zinc-300">—</span>}
        </p>
        {r.qualification && <p className="text-xs text-zinc-500">{r.qualification}</p>}
      </div>

      <span className="shrink-0 rounded-md bg-jne-navy/5 px-2 py-1 font-mono text-xs font-bold text-jne-navy">
        {r.rate === null ? "—" : `${r.rate}%`}
      </span>
      <span className="shrink-0 text-xs text-zinc-500">{r.pph_category || "—"}</span>
      <span className="shrink-0 font-mono text-xs text-zinc-500" title="Contoh Kode Bukti Potong Pajak / Kode Pajak BOQ">
        {r.kode_boq || "—"}
      </span>
      {!r.active && (
        <span className="shrink-0 rounded-full bg-zinc-200 px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-600">
          Nonaktif
        </span>
      )}

      <button
        type="button"
        onClick={() => setEditing(true)}
        className="shrink-0 rounded-lg border border-jne-border bg-white px-3 py-1.5 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg"
      >
        Ubah
      </button>
    </div>
  );
}

const emptyPph: PphReference = {
  id: 0,
  tax_category: "Badan",
  object_category: "",
  object_type: "",
  qualification: "",
  rate: null,
  rate_note: "",
  pph_category: "",
  required_doc: "",
  requires_validity: false,
  active: true,
  kode_boq: "",
};

function PphEditor({
  value,
  title,
  onCancel,
  onSave,
  onDelete,
}: {
  value: PphReference;
  title: string;
  onCancel: () => void;
  onSave: (body: PphReference) => Promise<boolean>;
  onDelete?: () => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<PphReference>(value);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<PphReference>) => setDraft((d) => ({ ...d, ...patch }));

  return (
    <div className="mb-3 rounded-2xl border-2 border-jne-red/30 bg-white p-4 shadow-sm">
      <p className="mb-3 text-sm font-bold text-jne-navy">{title}</p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Subjek Pajak">
          <select className={inputCls} value={draft.tax_category} onChange={(e) => set({ tax_category: e.target.value })}>
            <option value="Badan">Badan</option>
            <option value="Orang Pribadi">Orang Pribadi</option>
          </select>
        </Field>
        <Field label="Kategori Objek Pajak">
          <input className={inputCls} value={draft.object_category} onChange={(e) => set({ object_category: e.target.value })} />
        </Field>
        <Field label="Jenis Objek Pajak" wide>
          <input className={inputCls} value={draft.object_type} onChange={(e) => set({ object_type: e.target.value })} />
        </Field>
        <Field label="Kualifikasi" wide>
          <input className={inputCls} value={draft.qualification} onChange={(e) => set({ qualification: e.target.value })} />
        </Field>
        <Field label="Tarif %">
          <RateInput value={draft.rate} onChange={(rate) => set({ rate })} />
        </Field>
        <Field label="Kategori PPh">
          <input className={inputCls} value={draft.pph_category} onChange={(e) => set({ pph_category: e.target.value })} />
        </Field>
        <Field label="Catatan Tarif" wide>
          <input className={inputCls} value={draft.rate_note} onChange={(e) => set({ rate_note: e.target.value })} />
        </Field>
        <Field label="Contoh Kode Bukti Potong Pajak / Kode Pajak BOQ" wide>
          {/* Hanya contoh yang ditampilkan di samping isian supplier — kode
              sebenarnya tetap diketik supplier. */}
          <input
            className={`${inputCls} font-mono`}
            value={draft.kode_boq}
            onChange={(e) => set({ kode_boq: e.target.value })}
            placeholder="mis. 24-104-14 · boleh kosong"
          />
        </Field>
        <div className="sm:col-span-2">
          <DocPicker value={draft.required_doc} onChange={(required_doc) => set({ required_doc })} />
        </div>
        <Field label="Status">
          <select
            className={inputCls}
            value={draft.active ? "1" : "0"}
            onChange={(e) => set({ active: e.target.value === "1" })}
          >
            <option value="1">Aktif — ditawarkan ke supplier</option>
            <option value="0">Nonaktif — disembunyikan</option>
          </select>
        </Field>
        <Field label="Perlu masa berlaku">
          {/* Ada di model sejak awal tetapi tidak punya kendali di layar, jadi
              baris baru selalu lahir "tidak" tanpa pembuatnya pernah ditanya. */}
          <select
            className={inputCls}
            value={draft.requires_validity ? "1" : "0"}
            onChange={(e) => set({ requires_validity: e.target.value === "1" })}
          >
            <option value="0">Tidak</option>
            <option value="1">Ya — supplier mengisi tanggal berakhir</option>
          </select>
        </Field>
      </div>

      <EditorActions busy={busy} setBusy={setBusy} onCancel={onCancel} onSave={() => onSave(draft)} onDelete={onDelete} />
    </div>
  );
}

// ================= Sertifikat Khusus =================

/**
 * Sertifikat Khusus yang belum ada isinya.
 *
 * sort_order 0 menaruhnya di urutan paling atas daftar. Itu memang tempat yang
 * benar untuk sesuatu yang baru dibuat: pembuatnya perlu melihatnya lagi untuk
 * memeriksa hasilnya, bukan mencarinya di kaki daftar.
 */
const emptyProvision: SpecialProvision = {
  id: 0,
  code: "",
  label: "",
  rate: null,
  pph_category: "",
  required_doc: "",
  requires_validity: false,
  applies_to: "",
  sort_order: 0,
  active: true,
  kode_boq: "",
};

function ProvisionCard({
  p,
  index,
  dragging,
  onDragStart,
  onDragEnd,
  onDropAt,
  onSave,
  onDelete,
}: {
  p: SpecialProvision;
  index: number;
  dragging: number | null;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDropAt: () => void;
  onSave: (body: SpecialProvision) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);

  if (!editing) {
    return (
      <div
        // Hanya pegangannya yang draggable, bukan seluruh kartunya: kartu yang
        // ikut terseret saat teksnya diblok membuat menyalin kode jadi mustahil.
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          onDropAt();
        }}
        className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-4 py-3 transition-opacity ${
          p.active ? "border-jne-border bg-white" : "border-jne-border/60 bg-jne-bg/50"
        } ${dragging === index ? "opacity-40" : ""}`}
      >
        <span
          draggable
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          title="Seret untuk mengubah urutan"
          className="shrink-0 cursor-grab select-none px-1 text-base leading-none text-zinc-300 hover:text-zinc-500 active:cursor-grabbing"
          aria-hidden
        >
          ⠿
        </span>
        <span className="shrink-0 rounded-md bg-jne-navy/5 px-2 py-1 font-mono text-[11px] font-bold text-jne-navy">
          {p.code}
        </span>
        <p className={`min-w-0 flex-1 text-sm font-semibold ${p.active ? "text-jne-navy" : "text-zinc-400"}`}>{p.label}</p>
        <span className="shrink-0 text-xs text-zinc-500">{p.rate === null ? "—" : `${p.rate}%`}</span>
        {p.applies_to && (
          <span className="shrink-0 rounded-full bg-warning-100 px-2 py-0.5 text-[10px] font-bold text-warning-800">
            Perorangan saja
          </span>
        )}
        {!p.active && (
          <span className="shrink-0 rounded-full bg-zinc-200 px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-600">
            Nonaktif
          </span>
        )}
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="shrink-0 rounded-lg border border-jne-border bg-white px-3 py-1.5 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg"
        >
          Ubah
        </button>
      </div>
    );
  }

  return (
    <ProvisionEditor
      value={p}
      title={`Ubah — ${p.label}`}
      onCancel={() => setEditing(false)}
      onDelete={onDelete}
      onSave={async (body) => {
        const ok = await onSave({ ...body, id: p.id });
        if (ok) setEditing(false);
        return ok;
      }}
    />
  );
}

/**
 * Satu formulir untuk membuat maupun mengubah.
 *
 * Sempat ditulis hanya sebagai bagian "sedang disunting" di dalam kartu, dan
 * menambah tombol Buat berarti menyalinnya. Dua salinan formulir yang sama
 * adalah dua tempat yang harus diingat setiap kali kolomnya bertambah — dan
 * yang kedua selalu yang terlupakan. Bentuknya kini mengikuti PphEditor di
 * atas, sesama penyunting di layar yang sama.
 */
function ProvisionEditor({
  value,
  title,
  onCancel,
  onSave,
  onDelete,
}: {
  value: SpecialProvision;
  title: string;
  onCancel: () => void;
  onSave: (body: SpecialProvision) => Promise<boolean>;
  onDelete?: () => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<SpecialProvision>(value);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<SpecialProvision>) => setDraft((d) => ({ ...d, ...patch }));

  return (
    <div className="mb-3 rounded-2xl border-2 border-jne-red/30 bg-white p-4 shadow-sm">
      <p className="mb-3 text-sm font-bold text-jne-navy">{title}</p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Kode">
          {/* Kode inilah yang dipakai seed dan pembaca lain untuk mengenali
              barisnya, jadi ia harus unik — backend menolak yang kembar dengan
              menyebut kodenya. */}
          <input className={inputCls} value={draft.code} onChange={(e) => set({ code: e.target.value })} placeholder="mis. SKB_PPH23" />
        </Field>
        <Field label="Nama">
          <input
            className={inputCls}
            value={draft.label}
            onChange={(e) => set({ label: e.target.value })}
            placeholder="Nama yang dibaca supplier"
          />
        </Field>
        <Field label="Tarif %">
          <RateInput value={draft.rate} onChange={(rate) => set({ rate })} />
        </Field>
        <Field label="Kategori PPh">
          <input className={inputCls} value={draft.pph_category} onChange={(e) => set({ pph_category: e.target.value })} />
        </Field>
        <Field label="Contoh Kode Bukti Potong Pajak / Kode Pajak BOQ">
          <input
            className={`${inputCls} font-mono`}
            value={draft.kode_boq}
            onChange={(e) => set({ kode_boq: e.target.value })}
            placeholder="mis. 28-423-01 · boleh kosong"
          />
        </Field>
        <Field label="Berlaku untuk">
          {/* Hanya dua nilai yang dikenal alur registrasi. Kotak teks bebas di
              sini akan menghasilkan sertifikat yang diam-diam tidak pernah
              cocok dengan siapa pun. */}
          <select className={inputCls} value={draft.applies_to} onChange={(e) => set({ applies_to: e.target.value })}>
            <option value="">Semua supplier</option>
            <option value="Individual">Hanya perorangan</option>
          </select>
        </Field>
        <Field label="Status">
          <select
            className={inputCls}
            value={draft.active ? "1" : "0"}
            onChange={(e) => set({ active: e.target.value === "1" })}
          >
            <option value="1">Aktif — ditawarkan ke supplier</option>
            <option value="0">Nonaktif — disembunyikan</option>
          </select>
        </Field>
        <Field label="Perlu masa berlaku">
          {/* Sertifikat yang punya tanggal berakhir menuntut supplier mengisi
              "Berlaku Sampai" pada dokumennya. */}
          <select
            className={inputCls}
            value={draft.requires_validity ? "1" : "0"}
            onChange={(e) => set({ requires_validity: e.target.value === "1" })}
          >
            <option value="0">Tidak</option>
            <option value="1">Ya — supplier mengisi tanggal berakhir</option>
          </select>
        </Field>
        <div className="sm:col-span-2">
          <DocPicker value={draft.required_doc} onChange={(required_doc) => set({ required_doc })} />
        </div>
      </div>

      <EditorActions
        busy={busy}
        setBusy={setBusy}
        onCancel={() => {
          setDraft(value);
          onCancel();
        }}
        onSave={() => onSave(draft)}
        onDelete={onDelete}
      />
    </div>
  );
}

// ================= Potongan bersama =================

/**
 * Pemilih dokumen wajib.
 *
 * Kolomnya disimpan sebagai satu teks berisi nama dokumen yang dipisah koma —
 * bentuk itu dipertahankan karena seluruh pembacanya, termasuk export ke ERP,
 * sudah membacanya begitu. Yang berubah hanya cara mengisinya: dicentang dari
 * daftar yang sama persis dengan yang dipakai formulir supplier, sehingga tidak
 * mungkin lagi menuliskan nama dokumen yang tidak punya kotak unggah.
 */
function DocPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const picked = parseDocs(value);
  // Jenis dokumen tambahan dari Pengaturan → Dropdown ikut bisa dipilih:
  // formulir dan impor menuntutnya bila namanya disebut persis di sini.
  const docOptions = useOptions("document_type");
  const allDocs = [...ALL_DOC_TYPES, ...docOptions.map((o) => o.code).filter((d) => !ALL_DOC_TYPES.includes(d))];
  // Nama yang sudah terlanjur tersimpan tetapi tidak ada di daftar. Ditampilkan
  // apa adanya supaya bisa dilihat dan dilepas — menyembunyikannya akan membuat
  // isian yang salah bertahan tanpa ada yang tahu.
  const asing = picked.filter((d) => !allDocs.includes(d));

  const toggle = (doc: string) => {
    const next = picked.includes(doc) ? picked.filter((d) => d !== doc) : [...picked, doc];
    onChange(joinDocs(next));
  };

  return (
    <div>
      <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-zinc-400">
        Dokumen wajib {picked.length > 0 && <span className="text-jne-red">· {picked.length} dipilih</span>}
      </span>
      <div className="flex flex-wrap gap-1.5 rounded-lg border border-jne-border bg-jne-bg/40 p-2">
        {allDocs.map((doc) => {
          const on = picked.includes(doc);
          return (
            <button
              key={doc}
              type="button"
              onClick={() => toggle(doc)}
              aria-pressed={on}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all ${
                on ? "bg-jne-navy text-white" : "border border-jne-border bg-white text-zinc-500 hover:bg-white hover:text-jne-navy"
              }`}
            >
              {doc}
            </button>
          );
        })}
        {asing.map((doc) => (
          <button
            key={doc}
            type="button"
            onClick={() => toggle(doc)}
            title="Nama ini tidak ada di daftar dokumen — klik untuk melepasnya"
            className="rounded-full border border-warning-300 bg-warning-50 px-2.5 py-1 text-[11px] font-semibold text-warning-800"
          >
            {doc} ✕
          </button>
        ))}
      </div>
    </div>
  );
}

function EditorActions({
  busy,
  setBusy,
  onCancel,
  onSave,
  onDelete,
}: {
  busy: boolean;
  setBusy: (v: boolean) => void;
  onCancel: () => void;
  onSave: () => Promise<boolean>;
  onDelete?: () => Promise<boolean>;
}) {
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-jne-border/60 pt-3">
      {onDelete && (
        // Dua ketukan, bukan satu. Hapus di sini tidak bisa dibatalkan, dan
        // tombolnya duduk bersebelahan dengan Simpan.
        <div className="mr-auto flex items-center gap-2">
          {confirming ? (
            <>
              <span className="text-xs font-semibold text-jne-red">Hapus permanen?</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void onDelete().finally(() => {
                    setBusy(false);
                    setConfirming(false);
                  });
                }}
                className="rounded-lg bg-jne-red px-3 py-1.5 text-xs font-bold text-white transition-all hover:bg-jne-red-dark disabled:opacity-40"
              >
                Ya, hapus
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-lg px-2 py-1.5 text-xs font-semibold text-zinc-500 hover:text-jne-navy"
              >
                Batal
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="rounded-lg border border-danger-200 px-3 py-1.5 text-xs font-semibold text-jne-red transition-all hover:bg-danger-50"
            >
              Hapus
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={onCancel}
        className="rounded-lg border border-jne-border px-4 py-2 text-xs font-semibold text-zinc-500 transition-all hover:bg-jne-bg"
      >
        Batal
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void onSave().finally(() => setBusy(false));
        }}
        className="rounded-lg bg-jne-navy px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-navy/90 disabled:opacity-40"
      >
        {busy ? "Menyimpan…" : "Simpan"}
      </button>
    </div>
  );
}

function Caret({ open, small }: { open: boolean; small?: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={`${small ? "h-3.5 w-3.5" : "h-4 w-4"} shrink-0 text-zinc-400 transition-transform duration-200 ${
        open ? "rotate-90" : ""
      }`}
      aria-hidden
    >
      <path d="M7 5l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Tarif boleh kosong.
 *
 * Sebagian objek pajak memang tidak bertarif tetap — keterangannya ditulis di
 * Catatan Tarif. Kotak kosong harus berarti "tidak ada tarif", bukan nol persen,
 * karena nol persen adalah pernyataan yang berbeda dan ikut terkirim ke ERP.
 */
function RateInput({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <input
      type="number"
      step="0.01"
      min={0}
      max={100}
      className={inputCls}
      value={value ?? ""}
      placeholder="kosongkan bila tidak bertarif tetap"
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-zinc-400">{label}</span>
      {children}
    </label>
  );
}

function NoteBar({ note }: { note: Note }) {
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

const inputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";
