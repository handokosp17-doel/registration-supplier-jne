"use client";

// Navbar untuk seluruh halaman publik: beranda dan semua halaman autentikasi
// supplier (masuk, daftar, aktivasi, lupa/reset password).
//
// Dikumpulkan di satu komponen supaya bentuknya tidak pelan-pelan berbeda antar
// halaman — dulu beranda punya navbar sendiri sementara kartu autentikasi hanya
// menaruh logo di dalam kartunya.
//
// Tombol aksi menyesuaikan halaman yang sedang dibuka: "Masuk" disembunyikan di
// halaman masuk, "Daftar" disembunyikan di halaman daftar. Tanpa itu, navbar
// menawarkan tombol menuju halaman yang sedang dilihat.

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import LanguageToggle from "./LanguageToggle";

export default function PublicNavbar() {
  const pathname = usePathname();
  const { t } = useI18n();

  const onLoginPage = pathname === "/supplier/login";
  const onRegisterPage = pathname === "/supplier/register";

  return (
    <header className="sticky top-0 z-50 bg-white shadow-sm">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-3" aria-label={t("Beranda")}>
          <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-9 w-auto shrink-0 sm:h-11" />
          <span className="hidden h-8 w-px bg-jne-border sm:block" />
          <span className="hidden text-sm font-bold text-jne-navy sm:block">{t("Registrasi Supplier")}</span>
        </Link>

        <div className="flex items-center gap-2">
          <LanguageToggle />

          {!onLoginPage && (
            <Link
              href="/supplier/login"
              className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-jne-navy transition-all duration-200 hover:bg-jne-bg"
            >
              {t("Masuk")}
            </Link>
          )}
          {!onRegisterPage && (
            <Link
              href="/supplier/register"
              className="rounded-lg bg-jne-red px-4 py-2 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow"
            >
              {t("Daftar")}
            </Link>
          )}
        </div>
      </div>
      <div className="jne-accent-line" />
    </header>
  );
}
