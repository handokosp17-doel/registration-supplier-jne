"use client";

// Dropdown dengan kotak pencarian (combobox), tanpa dependensi eksternal.
//
// Sebelumnya komponen ini hidup di dalam halaman form registrasi. Form
// perbaikan sekarang memakai kontrol yang sama persis — dropdown tetap
// dropdown, bukan kotak teks bebas — jadi komponennya dipindahkan ke sini
// supaya hanya ada satu versi yang perlu dirawat.

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";

/** Nilai sentinel untuk pilihan "Lainnya… (ketik manual)". */
export const OTHER = "__other__";

export const selectInputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 shadow-sm transition-all duration-200 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20 placeholder:text-zinc-400";

export default function SearchableSelect({
  options,
  selected,
  displayLabel,
  onSelect,
  placeholder,
  disabled,
  loading,
  allowOther,
}: {
  options: { value: string; label: string }[];
  selected: string;
  displayLabel?: string;
  onSelect: (value: string) => void;
  placeholder: string;
  disabled?: boolean;
  loading?: boolean;
  allowOther?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);

  // Label yang ditampilkan: pakai displayLabel bila ada, atau ambil dari opsi terpilih.
  const shown = displayLabel || options.find((o) => o.value === selected)?.label || "";
  // Kotak pencarian hanya muncul untuk daftar yang cukup panjang.
  const showSearch = options.length > 6;

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
    return base.slice(0, 200);
  }, [options, query]);

  const pick = (v: string) => {
    onSelect(v);
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        className={`${selectInputCls} flex items-center justify-between text-left disabled:cursor-not-allowed disabled:bg-jne-bg disabled:text-zinc-400`}
      >
        <span className={`truncate ${shown ? "text-zinc-900" : "text-zinc-400"}`}>
          {loading ? "Memuat…" : shown || placeholder}
        </span>
        <svg className="ml-2 h-4 w-4 shrink-0 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && !disabled && (
        <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-jne-border bg-white shadow-lg">
          {showSearch && (
            <div className="p-2">
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Cari…")}
                className="w-full rounded-md border border-jne-border px-2 py-1.5 text-sm text-zinc-900 focus:border-jne-red focus:outline-none focus:ring-1 focus:ring-jne-red/30"
              />
            </div>
          )}
          <ul className="max-h-56 overflow-auto py-1 text-sm">
            {filtered.length === 0 && <li className="px-3 py-2 text-zinc-400">{t("Tidak ditemukan")}</li>}
            {filtered.map((o) => (
              <li key={o.value}>
                <button
                  type="button"
                  onClick={() => pick(o.value)}
                  className={`block w-full px-3 py-1.5 text-left transition-colors hover:bg-jne-navy/5 ${
                    o.value === selected ? "bg-jne-red/5 font-semibold text-jne-red" : "text-zinc-700"
                  }`}
                >
                  {o.label}
                </button>
              </li>
            ))}
            {allowOther && (
              <li className="border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => pick(OTHER)}
                  className="block w-full px-3 py-1.5 text-left font-medium text-jne-red hover:bg-danger-50"
                >
                  {t("Lainnya… (ketik manual)")}
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
