"use client";

// Pilihan dropdown yang diatur superadmin (backend/internal/options).
//
// Bank, mata uang, negara, jenis usaha, jenis alamat, tipe kontak, jenis
// dokumen, dan wilayah dulu di-bundle di frontend; sekarang isinya satu tabel
// di backend dan diubah dari layar Pengaturan → Dropdown. Yang tersimpan pada
// vendor tetap `code` — namanya hanya untuk dibaca.
//
// Daftar bundel lama (lib/banks.ts, countries.ts, currencies.ts) tetap ada
// sebagai isian awal selama jawaban server belum datang, dan sebagai cadangan
// bila server tidak terjangkau. Wilayah tidak punya cadangan: datanya terlalu
// besar untuk di-bundle, dan kecamatan/kelurahan memang sudah sejak dulu
// dimuat dari jaringan.

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/apiBase";
import { rememberBanks } from "@/lib/banks";
import { rememberCountries } from "@/lib/countries";
import { rememberCurrencies } from "@/lib/currencies";

export type OptionList =
  | "bank"
  | "currency"
  | "country"
  | "business_type"
  | "address_type"
  | "address_purpose"
  | "contact_type"
  | "business_category"
  | "document_type"
  | "department"
  | "job_title"
  | "province"
  | "city"
  | "district"
  | "village";

export interface Option {
  code: string;
  name: string;
}

// Satu permintaan per daftar per halaman: formulir dan editor perbaikan
// memanggil daftar yang sama berkali-kali. Yang gagal dibuang dari cache
// supaya panggilan berikutnya mencoba lagi.
const cache = new Map<string, Promise<Option[]>>();

/** Pilihan aktif sebuah daftar; `parent` = kode induk untuk wilayah. */
export function fetchOptions(list: OptionList, parent = ""): Promise<Option[]> {
  const key = `${list}|${parent}`;
  let p = cache.get(key);
  if (!p) {
    const q = parent ? `?parent=${encodeURIComponent(parent)}` : "";
    p = apiFetch(`/api/reference/options/${list}${q}`).then(async (r) => {
      if (!r.ok) throw new Error("Gagal memuat pilihan.");
      const d: unknown = await r.json();
      if (!Array.isArray(d)) throw new Error("Gagal memuat pilihan.");
      const opts = d as Option[];
      remember(list, opts);
      return opts;
    });
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

/** Buang cache — dipakai layar admin setelah mengubah sebuah daftar. */
export function forgetOptions(list: OptionList) {
  for (const k of [...cache.keys()]) if (k.startsWith(`${list}|`)) cache.delete(k);
}

/**
 * Pilihan sebuah daftar datar untuk dirender. `fallback` dipakai sampai
 * jawaban server datang, atau seterusnya bila server tidak terjangkau.
 */
export function useOptions(list: OptionList, fallback: Option[] = NONE): Option[] {
  const [opts, setOpts] = useState<Option[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetchOptions(list)
      .then((d) => alive && setOpts(d))
      .catch(() => {
        /* tetap memakai fallback */
      });
    return () => {
      alive = false;
    };
  }, [list]);
  return opts ?? fallback;
}

const NONE: Option[] = [];

// Pembantu sinkron (makeNamaBank, countryName, currencyName) dipakai di
// banyak tempat yang tidak bisa menunggu; mereka diberi daftar terbaru begitu
// daftar itu termuat.
function remember(list: OptionList, opts: Option[]) {
  if (list === "bank") rememberBanks(opts.map((o) => ({ abbr: o.code, name: o.name })));
  if (list === "country") rememberCountries(opts);
  if (list === "currency") rememberCurrencies(opts);
}
