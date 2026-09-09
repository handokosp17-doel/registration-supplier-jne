"use client";

// Filter tanggal untuk daftar registrasi: urutan dulu, baru rentangnya.
//
// Panel ini dulu dibuka oleh pemilih kolom — masuk / dibuat / diputuskan —
// karena satu registrasi memang punya tiga tanggal. Tetapi yang ditanyakan
// sehari-hari cuma satu, "kapan ini masuk", dan dua sisanya menyeret pertanyaan
// yang tidak sedang diajukan ke baris pertama panel. Sekarang rentangnya selalu
// mengukur TANGGAL MASUK, dan tempat teratas dipakai untuk hal yang benar-benar
// sering diubah: mau melihat yang terbaru dulu, atau yang terlama dulu.
//
// Bentuknya meniru popover Export di sebelahnya: tombol ringkas yang berubah
// merah saat filternya menyala, panelnya terbuka saat ditekan.

import { useState } from "react";
import { useI18n } from "@/lib/i18n";

/**
 * Urutan yang diminta pembaca. Kosong = biarkan urutan bawaan daftar, yaitu
 * urutan menurut Aging (yang paling mendesak di atas). Begitu salah satu
 * dipilih, pilihan itulah yang menang.
 */
export type DateSort = "" | "newest" | "oldest";

export interface DateRange {
  sort: DateSort;
  from: string;
  to: string;
}

export const EMPTY_RANGE: DateRange = { sort: "", from: "", to: "" };

export const SORT_LABEL: Record<Exclude<DateSort, "">, string> = {
  newest: "Terbaru",
  oldest: "Terlama",
};

/** Rentang dianggap aktif hanya bila salah satu ujungnya diisi. */
export function rangeActive(r: DateRange): boolean {
  return Boolean(r.from || r.to);
}

/** Tombolnya menyala bila ada rentang ATAU urutan yang diminta. */
export function filterActive(r: DateRange): boolean {
  return rangeActive(r) || r.sort !== "";
}

/** Format tanggal lokal jadi YYYY-MM-DD tanpa geser zona waktu. */
function iso(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const PRESETS: { label: string; range: () => [string, string] }[] = [
  {
    label: "7 hari terakhir",
    range: () => {
      const now = new Date();
      const from = new Date(now);
      from.setDate(from.getDate() - 6);
      return [iso(from), iso(now)];
    },
  },
  {
    label: "Bulan ini",
    range: () => {
      const now = new Date();
      return [iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso(now)];
    },
  },
  {
    label: "Bulan lalu",
    range: () => {
      const now = new Date();
      return [
        iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
        iso(new Date(now.getFullYear(), now.getMonth(), 0)),
      ];
    },
  },
  {
    label: "Tahun ini",
    range: () => {
      const now = new Date();
      return [iso(new Date(now.getFullYear(), 0, 1)), iso(now)];
    },
  },
];

/**
 * Menguji satu registrasi terhadap rentang.
 *
 * Nilai tanggal dari server berupa "YYYY-MM-DD HH:MM", jadi 10 karakter pertama
 * sudah cukup dan perbandingannya bisa dilakukan sebagai string — tanpa melalui
 * Date, yang justru memperkenalkan pergeseran zona waktu pada nilai yang
 * sebenarnya sudah berupa tanggal lokal.
 *
 * Registrasi yang kolom tanggalnya kosong TIDAK ikut: draft yang belum pernah
 * dikirim memang tidak punya tanggal masuk, dan memasukkannya ke rentang mana
 * pun akan membuat hitungannya salah.
 */
export function inRange(value: string | null | undefined, r: DateRange): boolean {
  if (!rangeActive(r)) return true;
  const day = (value ?? "").slice(0, 10);
  if (!day) return false;
  if (r.from && day < r.from) return false;
  if (r.to && day > r.to) return false;
  return true;
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4" aria-hidden>
      <rect x="3" y="4.5" width="14" height="12" rx="2" />
      <path d="M3 8.5h14M7 3v3M13 3v3" strokeLinecap="round" />
    </svg>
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

export default function DateRangeFilter({
  value,
  onChange,
}: {
  value: DateRange;
  onChange: (r: DateRange) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const active = filterActive(value);

  // Ringkasan di tombol: rentangnya bila ada ("12 Sep – 30 Sep", atau salah
  // satu ujungnya saja), kalau tidak ya urutan yang sedang diminta.
  const summary = rangeActive(value)
    ? [value.from, value.to].filter(Boolean).join(" – ")
    : value.sort
    ? t(SORT_LABEL[value.sort])
    : t("Filter Tanggal");

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title={t("Saring berdasarkan rentang tanggal")}
        aria-expanded={open}
        className={`flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2.5 text-sm font-semibold shadow-sm transition-all duration-200 hover:bg-jne-bg ${
          active ? "border-jne-red text-jne-red" : "border-jne-border text-jne-navy"
        }`}
      >
        <CalendarIcon />
        <span className="hidden max-w-[11rem] truncate sm:inline">{summary}</span>
        <ChevronIcon open={open} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />

          <div className="absolute right-0 top-full z-40 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-jne-border bg-white p-4 shadow-lg sm:w-[22rem]">
            <p className="text-sm font-bold text-jne-navy">{t("Tanggal masuk")}</p>

            {/* Menekan pilihan yang sedang aktif mematikannya kembali — tanpa
                itu, urutan Aging tidak bisa diraih lagi setelah sekali dipilih
                selain lewat "Hapus filter". */}
            <div className="mt-2.5">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-zinc-400">
                {t("Urutkan")}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(SORT_LABEL) as Exclude<DateSort, "">[]).map((s) => (
                  <button
                    key={s}
                    onClick={() => onChange({ ...value, sort: value.sort === s ? "" : s })}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all ${
                      value.sort === s
                        ? "bg-jne-navy text-white"
                        : "border border-jne-border text-zinc-500 hover:bg-jne-bg hover:text-jne-navy"
                    }`}
                  >
                    {t(SORT_LABEL[s])}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  onClick={() => {
                    const [from, to] = p.range();
                    onChange({ ...value, from, to });
                  }}
                  className="rounded-full border border-jne-border px-2.5 py-1 text-[11px] font-semibold text-zinc-500 transition-all hover:bg-jne-bg hover:text-jne-navy"
                >
                  {t(p.label)}
                </button>
              ))}
            </div>

            {/* Dua kolom baru setelah 400px: input tanggal bawaan peramban punya
                lebar minimum sendiri, dan di bawah itu isinya terpotong. */}
            <div className="mt-3 grid grid-cols-1 gap-2 xs:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-zinc-500">{t("Dari")}</span>
                <input
                  type="date"
                  className={dateCls}
                  value={value.from}
                  max={value.to || undefined}
                  onChange={(e) => onChange({ ...value, from: e.target.value })}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-zinc-500">{t("Sampai")}</span>
                <input
                  type="date"
                  className={dateCls}
                  value={value.to}
                  min={value.from || undefined}
                  onChange={(e) => onChange({ ...value, to: e.target.value })}
                />
              </label>
            </div>

            <p className="mt-2.5 text-[11px] leading-relaxed text-zinc-400">
              {t("Registrasi yang belum pernah dikirim tidak punya tanggal masuk, jadi tidak ikut ditampilkan.")}
            </p>

            <div className="mt-3 flex justify-end gap-2">
              <button
                onClick={() => onChange(EMPTY_RANGE)}
                disabled={!active}
                className="rounded-lg border border-jne-border px-3 py-1.5 text-xs font-semibold text-zinc-500 transition-all hover:bg-jne-bg disabled:opacity-40"
              >
                {t("Hapus filter")}
              </button>
              <button
                onClick={() => setOpen(false)}
                className="rounded-lg bg-jne-navy px-3.5 py-1.5 text-xs font-bold text-white transition-all hover:bg-jne-navy/90"
              >
                {t("Selesai")}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const dateCls =
  "w-full rounded-lg border border-jne-border bg-white px-2.5 py-1.5 text-xs text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";
