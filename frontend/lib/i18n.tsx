"use client";

// Dwibahasa Indonesia–Inggris.
//
// Kuncinya adalah kalimat Bahasa Indonesia itu sendiri, bukan kode seperti
// "supplier.portal.title". Pilihan ini disengaja:
//
//   - Antarmuka ini sudah ditulis penuh dalam Bahasa Indonesia. Memberi kode
//     pada setiap kalimat berarti menulis ulang seluruhnya sebelum satu kata
//     pun diterjemahkan.
//   - Kalimat yang belum ada terjemahannya tampil apa adanya dalam Bahasa
//     Indonesia. Terjemahan yang tertinggal menghasilkan halaman campur, bukan
//     halaman penuh "missing.key.42".
//   - Yang membaca kode melihat kalimat sungguhan, bukan kode yang harus
//     ditelusuri ke berkas lain untuk tahu bunyinya.
//
// Harganya: mengubah kalimat Indonesia memutus terjemahannya. Itu ditangani
// pemeriksa di scripts/check-i18n.mjs, yang mendaftar kunci yang tidak lagi
// dipakai dan kalimat yang belum punya terjemahan.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { en } from "./locales/en";

export type Lang = "id" | "en";

const STORAGE_KEY = "jne_lang";

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  /** Menerjemahkan satu kalimat. */
  t: (idText: string) => string;
  /**
   * Menerjemahkan kalimat bertemplat.
   *
   *	tf("Sisa {n} data", { n: 3 })
   *
   * Templat dipakai supaya angka dan nama tidak memecah satu kalimat menjadi
   * beberapa potongan — susunan kata dua bahasa jarang sama, dan potongan yang
   * disambung di kode tidak bisa disusun ulang oleh penerjemah.
   */
  tf: (idText: string, vars: Record<string, string | number>) => string;
}

/**
 * Penerjemah saja, tanpa kendali bahasa.
 *
 * Dipakai fungsi biasa yang menerima penerjemah sebagai argumen — fungsi
 * seperti itu tidak boleh memanggil hook, tetapi tetap perlu menghasilkan
 * kalimat dalam bahasa yang sedang aktif.
 */
export type Translate = Pick<Ctx, "t" | "tf">;

const LanguageContext = createContext<Ctx | null>(null);

/** Membaca pilihan bahasa yang tersimpan. */
function storedLang(): Lang {
  if (typeof window === "undefined") return "id";
  const saved = window.localStorage.getItem(STORAGE_KEY);
  return saved === "en" ? "en" : "id";
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  // Selalu mulai dari "id" supaya hasil render server dan render pertama di
  // client sama persis. Pilihan yang tersimpan diterapkan setelah mount —
  // membacanya saat render pertama menyebabkan hydration mismatch.
  const [lang, setLangState] = useState<Lang>("id");

  useEffect(() => {
    // Pembacaan dibungkus fungsi tersendiri: membaca localStorage adalah
    // sinkronisasi dengan sistem di luar React, dan itu memang tempatnya di
    // dalam efek — bukan setState berantai yang dilarang aturan lint.
    const applyStored = () => {
      const saved = storedLang();
      if (saved !== "id") setLangState(saved);
    };
    applyStored();
  }, []);

  // Atribut lang dokumen ikut berubah: ia yang dipakai pembaca layar untuk
  // memilih pelafalan, dan peramban untuk menawarkan terjemahan.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      window.localStorage.setItem(STORAGE_KEY, l);
    } catch {
      // Penyimpanan penuh atau ditolak: bahasanya tetap berubah untuk sesi ini.
    }
  }, []);

  const value = useMemo<Ctx>(() => {
    const t = (idText: string) => (lang === "id" ? idText : en[idText] ?? idText);
    return {
      lang,
      setLang,
      t,
      tf: (idText, vars) =>
        t(idText).replace(/\{(\w+)\}/g, (whole, key: string) =>
          key in vars ? String(vars[key]) : whole
        ),
    };
  }, [lang, setLang]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/**
 * Provider yang mengunci satu bahasa untuk sebuah cabang halaman.
 *
 * Dipakai area staf JNE, yang sengaja tetap berbahasa Indonesia: penggunanya
 * karyawan JNE, dan istilah yang mereka pakai sehari-hari — Objek Pajak, PKP,
 * Kode BOQ — memang istilah Indonesia. Menerjemahkannya justru membuat layar
 * lebih sulit dibaca, bukan lebih mudah.
 *
 * Tanpa efek sama sekali. Ia hanya menimpa context di cabangnya, jadi pilihan
 * bahasa yang tersimpan di peramban tidak ikut terbawa ke sini — termasuk bila
 * satu komputer dipakai bergantian oleh supplier dan staf.
 */
export function FixedLanguageProvider({
  lang,
  children,
}: {
  lang: Lang;
  children: React.ReactNode;
}) {
  const value = useMemo<Ctx>(() => {
    const t = (idText: string) => (lang === "id" ? idText : en[idText] ?? idText);
    return {
      lang,
      setLang: () => {},
      t,
      tf: (idText, vars) =>
        t(idText).replace(/\{(\w+)\}/g, (whole, key: string) =>
          key in vars ? String(vars[key]) : whole
        ),
    };
  }, [lang]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/**
 * Menerjemahkan label yang datang dari server.
 *
 * Kebanyakan label bisa dicari langsung di kamus. Dua di antaranya tidak:
 * server menyusunnya dengan nomor urut — "Kontak #2 (utama)", "Objek Pajak #1 ·
 * BOQ 24-100-01" — sehingga tidak pernah cocok sebagai kunci tetap. Keduanya
 * dikenali polanya di sini, lalu diterjemahkan sebagai templat.
 *
 * Label yang tidak dikenali dikembalikan lewat t() biasa, dan kalau kamusnya
 * tidak punya pasangannya ia tampil apa adanya dalam Bahasa Indonesia.
 */
export function serverLabel(raw: string, { t, tf }: Translate): string {
  const contact = raw.match(/^Kontak #(\d+)( \(utama\))?$/);
  if (contact) {
    return contact[2]
      ? tf("Kontak #{n} (utama)", { n: contact[1] })
      : tf("Kontak #{n}", { n: contact[1] });
  }

  const bank = raw.match(/^Rekening #(\d+)( \(utama\))?$/);
  if (bank) return bank[2] ? tf("Rekening #{n} (utama)", { n: bank[1] }) : tf("Rekening #{n}", { n: bank[1] });

  const mapping = raw.match(/^Objek Pajak #(\d+)(?: · BOQ (.+))?$/);
  if (mapping) {
    return mapping[2]
      ? tf("Objek Pajak #{n} · BOQ {boq}", { n: mapping[1], boq: mapping[2] })
      : tf("Objek Pajak #{n}", { n: mapping[1] });
  }

  return t(raw);
}

/**
 * Hook penerjemah.
 *
 * Aman dipanggil di luar provider: mengembalikan Bahasa Indonesia apa adanya.
 * Tanpa ini, satu komponen yang terlewat dibungkus akan menjatuhkan seluruh
 * halaman — hukuman yang terlalu berat untuk sebuah teks.
 */
export function useI18n(): Ctx {
  const ctx = useContext(LanguageContext);
  if (ctx) return ctx;
  const t = (idText: string) => idText;
  return {
    lang: "id",
    setLang: () => {},
    t,
    tf: (idText, vars) =>
      idText.replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? String(vars[key]) : whole)),
  };
}
