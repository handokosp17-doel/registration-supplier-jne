"use client";

// Tombol bahasa ID / EN.
//
// Bentuknya dua segmen berdampingan, bukan dropdown: pilihannya hanya dua, dan
// dropdown menyembunyikan separuh pilihan di balik satu klik tambahan tanpa
// menghemat ruang yang berarti. Segmen yang aktif terlihat langsung, jadi
// tombol ini sekaligus menjawab "sekarang bahasa apa".

import { Lang, useI18n } from "@/lib/i18n";

const OPTIONS: { code: Lang; label: string; title: string }[] = [
  { code: "id", label: "ID", title: "Bahasa Indonesia" },
  { code: "en", label: "EN", title: "English" },
];

export default function LanguageToggle({ className = "" }: { className?: string }) {
  const { lang, setLang } = useI18n();

  return (
    <div
      className={`flex shrink-0 items-center rounded-lg border border-jne-border bg-white p-0.5 ${className}`}
      role="group"
      aria-label="Bahasa / Language"
    >
      {OPTIONS.map((o) => {
        const active = lang === o.code;
        return (
          <button
            key={o.code}
            type="button"
            onClick={() => setLang(o.code)}
            title={o.title}
            aria-pressed={active}
            className={`rounded-md px-2 py-1 text-[11px] font-bold transition-all duration-200 ${
              active ? "bg-jne-navy text-white" : "text-zinc-400 hover:text-jne-navy"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
