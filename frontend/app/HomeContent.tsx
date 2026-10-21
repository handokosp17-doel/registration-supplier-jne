"use client";

// Isi beranda.
//
// Dipisahkan dari page.tsx karena penerjemahan berjalan di client (pilihan
// bahasa ada di peramban pengguna), sedangkan page.tsx harus tetap komponen
// server agar bisa mengekspor metadata halaman.
//
// Susunan barunya: pita hero gelap yang memakai warna navy brand sebagai
// bidang, bukan sekadar warna teks — judul dan dua tombol utama berdiri di
// atasnya — lalu tiga langkah sebagai rel bernomor di bawah pita. Kartu status
// dan blok FAQ sengaja tidak ada di sini: keduanya sempat dicoba dan dibuang
// pada tinjauan desain.

import Link from "next/link";
import PublicNavbar from "@/components/PublicNavbar";
import { useI18n } from "@/lib/i18n";

export default function HomeContent() {
  const { t } = useI18n();

  return (
    <div className="flex min-h-screen flex-col bg-jne-bg">
      {/* Navbar yang sama dipakai beranda dan seluruh halaman autentikasi. */}
      <PublicNavbar />

      <main className="flex flex-1 flex-col">
        {/* ---------- Pita hero ---------- */}
        <section className="bg-jne-navy bg-[radial-gradient(900px_340px_at_82%_-10%,#2D2494_0%,transparent_70%)]">
          <div className="animate-fade-in mx-auto w-full max-w-5xl px-4 py-16 sm:px-6 sm:py-20">
            <h1 className="max-w-2xl text-3xl font-extrabold leading-[1.12] tracking-tight text-white text-balance sm:text-4xl lg:text-[2.75rem]">
              {t("Portal Registrasi Supplier JNE")}
            </h1>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-white/70 sm:text-[0.9375rem]">
              {t(
                "Lengkapi data perusahaan dan dokumen Anda, lalu pantau proses verifikasi supplier JNE sampai selesai — semuanya di satu halaman."
              )}
            </p>

            <div className="mt-8 flex flex-col gap-3 xs:flex-row xs:flex-wrap">
              <Link
                href="/supplier/register"
                className="rounded-lg bg-jne-red px-6 py-3 text-center text-sm font-bold text-white shadow-[0_6px_18px_-6px_rgba(215,25,33,0.7)] transition-all duration-200 hover:bg-jne-red-dark"
              >
                {t("Daftar Sebagai Supplier")}
              </Link>
              <Link
                href="/supplier/login"
                className="rounded-lg border border-white/25 px-6 py-3 text-center text-sm font-semibold text-white transition-all duration-200 hover:border-white/50 hover:bg-white/5"
              >
                {t("Sudah punya akun? Masuk")}
              </Link>
            </div>
          </div>
        </section>

        {/* ---------- Rel tiga langkah ----------
            Tetap satu alur bernomor seperti sebelumnya, tetapi nomornya kini
            lingkaran yang duduk di satu garis mendatar: urutan terbaca sekali
            lihat, dan langkah ketiga yang belum dijalani tampil sebagai
            lingkaran kosong, bukan lingkaran merah keempat yang setara. */}
        <section className="flex-1 border-t border-jne-border bg-jne-bg-warm">
          <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 sm:py-14">
            <h2 className="text-lg font-bold tracking-tight text-jne-navy sm:text-xl">
              {t("Tiga langkah sampai terdaftar")}
            </h2>

            <div className="relative mt-7">
              {/* Garis penghubung hanya muncul saat ketiganya sejajar. */}
              <span className="absolute left-0 right-0 top-[15px] hidden h-px bg-jne-border sm:block" />
              <ol className="relative grid grid-cols-1 gap-6 sm:grid-cols-3 sm:gap-9">
                <Step
                  index={1}
                  title={t("Buat akun")}
                  description={t("Daftar dengan email perusahaan, lalu aktifkan akun dengan kode yang kami kirim.")}
                />
                <Step
                  index={2}
                  title={t("Isi registrasi")}
                  description={t("Lengkapi data perusahaan, objek pajak, rekening bank, dan unggah dokumennya.")}
                />
                <Step
                  index={3}
                  done={false}
                  title={t("Pantau verifikasi")}
                  description={t("Tim JNE memeriksa data Anda. Hasilnya dikirim ke email dan tampil di portal.")}
                />
              </ol>
            </div>
          </div>
        </section>
      </main>

      {/* Tautan ke kebijakan privasi juga syarat Google untuk aplikasi OAuth
          (login Google dan Gmail API): halaman depan harus menautkannya. */}
      <footer className="border-t border-jne-border/60 py-5 text-center text-xs text-zinc-400">
        <Link href="/privasi" className="font-semibold text-zinc-500 transition-colors hover:text-jne-navy">
          {t("Kebijakan Privasi")}
        </Link>
      </footer>
    </div>
  );
}

function Step({
  index,
  title,
  description,
  done = true,
}: {
  index: number;
  title: string;
  description: string;
  /** Langkah yang belum dijalani digambar sebagai lingkaran kosong. */
  done?: boolean;
}) {
  return (
    <li className="flex gap-3.5 sm:block">
      <span
        className={`flex size-[30px] shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums ${
          done ? "border-jne-red bg-jne-red text-white" : "border-jne-border bg-white text-zinc-400"
        }`}
      >
        {index}
      </span>
      <div>
        <h3 className="mt-0.5 text-sm font-bold text-jne-navy sm:mt-4 sm:text-[0.9375rem]">{title}</h3>
        <p className="mt-1.5 max-w-[22rem] text-xs leading-relaxed text-zinc-500 sm:text-[0.78125rem]">
          {description}
        </p>
      </div>
    </li>
  );
}
