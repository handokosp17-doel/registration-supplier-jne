// / — halaman depan, khusus untuk supplier.
//
// Alamat ini yang dibagikan ke calon supplier, jadi isinya hanya soal mereka.
// Area internal staf JNE sengaja TIDAK ditautkan dari sini maupun dari halaman
// publik mana pun: tidak ada alasan memberi tahu supplier bahwa ada pintu
// internal, dan alamatnya pun disamarkan (lihat lib/staffPath.ts).
//
// Staf mengakses dashboardnya lewat alamat yang dibagikan secara internal.

import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Registrasi Supplier JNE",
  description: "Portal pendaftaran dan verifikasi supplier JNE Express.",
};

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-jne-bg">
      <header className="bg-white shadow-sm">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-6 py-3">
          <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-11 w-auto" />
          <div className="h-8 w-px bg-jne-border" />
          <p className="text-sm font-bold text-jne-navy">Registrasi Supplier</p>
        </div>
        <div className="jne-accent-line" />
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-4 py-12">
        <div className="animate-fade-in">
          <h1 className="text-2xl font-bold text-jne-navy sm:text-3xl">Portal Registrasi Supplier JNE</h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-600">
            Daftarkan perusahaan Anda sebagai supplier JNE — data perusahaan, dokumen legalitas, data perpajakan,
            dan rekening bank — lalu pantau proses verifikasinya sampai selesai.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/supplier/register"
              className="rounded-lg bg-jne-red px-6 py-3 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow"
            >
              Daftar Sebagai Supplier
            </Link>
            <Link
              href="/supplier/login"
              className="rounded-lg border border-jne-border bg-white px-6 py-3 text-sm font-semibold text-jne-navy shadow-sm transition-all duration-200 hover:bg-jne-bg"
            >
              Sudah punya akun? Masuk
            </Link>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StepCard
              step="1"
              title="Buat akun"
              description="Daftar dengan email perusahaan, lalu aktifkan akun dengan kode yang kami kirim."
            />
            <StepCard
              step="2"
              title="Isi registrasi"
              description="Lengkapi data perusahaan, objek pajak, rekening bank, dan unggah dokumennya."
            />
            <StepCard
              step="3"
              title="Pantau verifikasi"
              description="Tim JNE memeriksa data Anda. Hasilnya dikirim ke email dan tampil di portal."
            />
          </div>
        </div>
      </main>

      <footer className="border-t border-jne-border bg-white py-4">
        <p className="mx-auto max-w-4xl px-6 text-xs text-zinc-400">
          © {new Date().getFullYear()} JNE Express — Vendor Management
        </p>
      </footer>
    </div>
  );
}

function StepCard({ step, title, description }: { step: string; title: string; description: string }) {
  return (
    <div className="rounded-2xl border border-jne-border bg-white p-5 shadow-sm">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-jne-navy/10 text-xs font-bold text-jne-navy">
        {step}
      </span>
      <h2 className="mt-3 text-sm font-bold text-jne-navy">{title}</h2>
      <p className="mt-1 text-xs leading-relaxed text-zinc-500">{description}</p>
    </div>
  );
}
