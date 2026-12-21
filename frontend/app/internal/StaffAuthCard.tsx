"use client";

// Kartu untuk halaman akun staf di luar dashboard: aktivasi dan ganti password.
// Bentuknya sama dengan halaman masuk staf supaya ketiganya terbaca satu alur.
// Pesan error dari server diterjemahkan di sini, untuk semua halaman pemakainya.

import Image from "next/image";
import { useI18n } from "@/lib/i18n";
import { translateAuthMessage } from "@/lib/authMessages";

export default function StaffAuthCard({
  title,
  subtitle,
  notice,
  error,
  children,
}: {
  title: string;
  subtitle: React.ReactNode;
  notice?: string;
  error?: string;
  children?: React.ReactNode;
}) {
  const tr = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4 py-10">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="rounded-2xl border border-jne-border bg-white p-6 shadow-md sm:p-8">
          <div className="mb-6 flex flex-col items-center text-center">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-11 w-auto" />
            <h1 className="mt-4 text-lg font-bold text-jne-navy">{title}</h1>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">{subtitle}</p>
          </div>

          {notice && (
            <div className="mb-4 rounded-lg border border-success-200 bg-success-50 px-3 py-2.5 text-xs font-medium leading-relaxed text-success-800">
              {notice}
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg border border-danger-200 bg-danger-50 px-3 py-2.5 text-xs font-medium leading-relaxed text-jne-red">
              {translateAuthMessage(error, tr)}
            </div>
          )}

          {children}
        </div>
      </div>
    </div>
  );
}

export const staffInputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";

export const staffButtonCls =
  "mt-2 w-full rounded-lg bg-jne-red px-5 py-2.5 text-center text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow disabled:opacity-50";
