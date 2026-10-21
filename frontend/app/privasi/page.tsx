// /privasi — kebijakan privasi portal supplier.
//
// Selain untuk supplier, alamat ini didaftarkan di Google Cloud Console
// (OAuth consent screen → Branding) sebagai privacy policy URL: Google
// mewajibkannya sebelum aplikasi OAuth bisa berstatus "In production", dan
// aplikasi itu yang dipakai untuk login Google serta pengiriman email lewat
// Gmail API.
//
// Hanya Bahasa Indonesia, sengaja: ini teks kebijakan, dan terjemahan yang
// berbeda makna sedikit saja lebih berbahaya daripada tidak ada terjemahan.
// Isinya perlu disetujui pihak JNE sebelum dianggap final.

import type { Metadata } from "next";
import Link from "next/link";
import PublicNavbar from "@/components/PublicNavbar";

export const metadata: Metadata = {
  title: "Kebijakan Privasi — Registrasi Supplier JNE",
  description: "Bagaimana Portal Registrasi Supplier JNE mengumpulkan, memakai, dan melindungi data Anda.",
};

/** Tanggal berlaku versi teks ini. Ubah setiap kali isinya berubah. */
const UPDATED = "21 Oktober 2026";

/** Alamat yang dihubungi untuk pertanyaan privasi. Ganti dengan alamat resmi tim. */
const CONTACT_EMAIL = "afadhil15156@gmail.com";

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-jne-bg">
      <PublicNavbar />

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <article className="rounded-2xl border border-jne-border bg-white p-6 shadow-sm sm:p-10">
          <h1 className="text-2xl font-extrabold tracking-tight text-jne-navy sm:text-3xl">Kebijakan Privasi</h1>
          <p className="mt-2 text-xs text-zinc-400">Terakhir diperbarui: {UPDATED}</p>

          <p className={p}>
            Kebijakan ini menjelaskan data apa yang dikumpulkan Portal Registrasi Supplier JNE (&ldquo;Portal&rdquo;),
            untuk apa data itu dipakai, dan bagaimana kami melindunginya. Portal dipakai calon supplier untuk mendaftar
            dan oleh tim internal JNE untuk memverifikasi pendaftaran tersebut.
          </p>

          <Section title="1. Data yang kami kumpulkan">
            <ul className={ul}>
              <li>
                <b>Data akun</b> — nama dan alamat email. Password disimpan dalam bentuk hash, tidak pernah dalam bentuk
                yang bisa dibaca. Bila Anda masuk dengan Google, kami menerima nama, alamat email, dan foto profil akun
                Google Anda.
              </li>
              <li>
                <b>Data perusahaan</b> — identitas perusahaan, NPWP dan status perpajakan, alamat, narahubung, serta data
                rekening bank untuk pembayaran.
              </li>
              <li>
                <b>Dokumen</b> — berkas yang Anda unggah sebagai syarat pendaftaran, misalnya NPWP, akta pendirian, dan
                surat keterangan pajak.
              </li>
              <li>
                <b>Data teknis</b> — alamat IP dan catatan aktivitas (misalnya waktu login dan perubahan data) untuk
                keamanan dan jejak audit, serta cookie sesi yang menjaga Anda tetap masuk.
              </li>
            </ul>
          </Section>

          <Section title="2. Untuk apa data dipakai">
            <ul className={ul}>
              <li>Memproses dan memverifikasi pendaftaran Anda sebagai supplier JNE.</li>
              <li>Mengirim email terkait akun dan pendaftaran: kode aktivasi, reset password, dan hasil verifikasi.</li>
              <li>Menjaga keamanan Portal serta mencatat siapa mengubah apa, untuk keperluan audit.</li>
            </ul>
            <p className={p}>Data Anda tidak dijual dan tidak dipakai untuk iklan.</p>
          </Section>

          <Section title="3. Layanan Google">
            <p className={p}>Portal memakai layanan Google untuk dua hal:</p>
            <ul className={ul}>
              <li>
                <b>Masuk dengan Google</b> — hanya untuk mengenali akun Anda (nama, email, foto profil).
              </li>
              <li>
                <b>Pengiriman email</b> — email otomatis Portal dikirim lewat Gmail API dari akun pengirim milik tim.
                Izin yang dipakai hanya untuk <i>mengirim</i> email; Portal tidak membaca, menyimpan, atau mengubah isi
                kotak masuk akun mana pun.
              </li>
            </ul>
            <p className={p}>
              Penggunaan dan pengalihan informasi yang diterima dari Google API mematuhi{" "}
              <a
                className={a}
                href="https://developers.google.com/terms/api-services-user-data-policy"
                target="_blank"
                rel="noopener noreferrer"
              >
                Google API Services User Data Policy
              </a>
              , termasuk persyaratan Limited Use.
            </p>
          </Section>

          <Section title="4. Siapa yang bisa melihat data Anda">
            <p className={p}>
              Hanya tim internal JNE yang berwenang memverifikasi pendaftaran (misalnya Procurement, Tax, dan Treasury),
              sesuai bagian data yang menjadi tanggung jawabnya. Data disimpan pada penyedia infrastruktur (hosting,
              basis data, penyimpanan berkas, dan pengiriman email) yang memprosesnya semata-mata untuk menjalankan
              Portal.
            </p>
          </Section>

          <Section title="5. Keamanan dan penyimpanan">
            <p className={p}>
              Akses ke data dibatasi menurut peran, sesi login memakai cookie yang tidak bisa dibaca skrip halaman, dan
              setiap akses ke dokumen tercatat. Data pendaftaran disimpan selama diperlukan untuk hubungan kerja sama
              dengan JNE dan untuk memenuhi kewajiban hukum dan audit.
            </p>
          </Section>

          <Section title="6. Hak Anda">
            <ul className={ul}>
              <li>Melihat data pendaftaran Anda kapan saja melalui Portal.</li>
              <li>Meminta perbaikan data melalui fitur permintaan ubah data di Portal.</li>
              <li>
                Mencabut akses Google yang pernah Anda berikan, melalui{" "}
                <a className={a} href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">
                  myaccount.google.com/permissions
                </a>
                .
              </li>
              <li>Meminta informasi atau penghapusan data dengan menghubungi kami di alamat di bawah.</li>
            </ul>
          </Section>

          <Section title="7. Perubahan kebijakan">
            <p className={p}>
              Kebijakan ini dapat diperbarui sewaktu-waktu. Tanggal di bagian atas halaman menunjukkan versi yang
              berlaku.
            </p>
          </Section>

          <Section title="8. Kontak">
            <p className={p}>
              Pertanyaan tentang privasi dan data Anda dapat dikirim ke{" "}
              <a className={a} href={`mailto:${CONTACT_EMAIL}`}>
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </Section>

          <div className="mt-10 border-t border-jne-border/60 pt-5">
            <Link href="/" className="text-sm font-semibold text-jne-red hover:text-jne-red-dark">
              ← Kembali ke beranda
            </Link>
          </div>
        </article>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-base font-bold text-jne-navy sm:text-lg">{title}</h2>
      {children}
    </section>
  );
}

const p = "mt-3 text-sm leading-relaxed text-zinc-600";
const ul = "mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-zinc-600";
const a = "font-semibold text-jne-red underline-offset-2 hover:underline";
