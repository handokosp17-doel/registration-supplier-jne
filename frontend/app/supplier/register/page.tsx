"use client";

// /supplier/register — buat akun baru.
//
// Pendaftaran tidak pernah langsung memberi sesi. Kalau server mewajibkan
// aktivasi, pengguna diantar ke /supplier/activate; kalau tidak, ke halaman masuk.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { useRouter } from "next/navigation";
import AuthShell, { Labeled, PasswordInput, SubmitButton, authInputCls } from "../AuthShell";
import { AuthError, AuthOptions, fetchAuthOptions, registerWithPassword } from "@/lib/vendorAuth";

export default function SupplierRegisterPage() {
  const { t, tf } = useI18n();
  const router = useRouter();

  const [options, setOptions] = useState<AuthOptions | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorAction, setErrorAction] = useState<React.ReactNode>(null);

  useEffect(() => {
    fetchAuthOptions().then(setOptions).catch(() => setOptions(null));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Diperiksa saat tombol ditekan, bukan sambil mengetik.
    //
    // Peringatan yang menyala pada huruf pertama konfirmasi menuduh sebelum
    // ada yang salah: mengetik ulang password yang panjang memang melewati
    // puluhan keadaan "belum sama", dan semuanya benar.
    if (password !== confirm) {
      setError(t("Konfirmasi password tidak sama dengan password di atas."));
      setErrorAction(null);
      return;
    }

    setBusy(true);
    setError("");
    setErrorAction(null);

    try {
      const result = await registerWithPassword(name, email, password);
      const target = result.verification_required
        ? `/supplier/activate?email=${encodeURIComponent(result.email)}&sent=1`
        : `/supplier/login?email=${encodeURIComponent(result.email)}&registered=1`;
      router.replace(target);
      return;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Pendaftaran gagal. Silakan coba lagi."));
      if (err instanceof AuthError) setErrorAction(<ActionLink err={err} typedEmail={email} />);
      setBusy(false);
    }
  };

  const minLength = options?.min_password_length ?? 8;
  const domains = options?.allowed_email_domains ?? [];


  return (
    <AuthShell
      title={t("Daftar Akun Supplier")}
      subtitle={t("Buat akun untuk mulai mengisi formulir registrasi supplier.")}
      error={error}
      errorAction={errorAction}
      footer={
        <>
          {t("Sudah punya akun?")}{" "}
          <Link href="/supplier/login" className="font-bold text-jne-red hover:underline">
            {t("Masuk di sini")}
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Labeled label={t("Nama / Nama Perusahaan")}>
          <input
            className={authInputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("PT Contoh Sejahtera")}
            autoComplete="organization"
            autoFocus
          />
        </Labeled>

        <Labeled
          label={t("Email")}
          hint={domains.length > 0 ? tf("Domain yang diizinkan: {domains}", { domains: domains.join(", ") }) : undefined}
        >
          <input
            type="email"
            required
            className={authInputCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("nama@perusahaan.co.id")}
            autoComplete="email"
          />
        </Labeled>

        <Labeled label={t("Password")} hint={tf("Minimal {n} karakter, mengandung huruf dan angka.", { n: minLength })}>
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" />
          {/* Tiga ruas kekuatan password: panjang cukup, ada huruf, ada angka.
              Bukan skor rahasia — tiap ruas mewakili satu syarat yang sudah
              tertulis di keterangan atas, jadi yang belum menyala langsung
              memberi tahu apa yang masih kurang. */}
          <Strength password={password} minLength={minLength} />
        </Labeled>

        <Labeled
          label={t("Konfirmasi Password")}
          hint={t("Ketik ulang password yang sama untuk memastikan tidak ada salah ketik.")}
        >
          <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" />
        </Labeled>

        <SubmitButton busy={busy}>{t("Daftar")}</SubmitButton>
      </form>

    </AuthShell>
  );
}

/**
 * Kekuatan password sebagai tiga ruas, bukan satu kata.
 *
 * "Lemah / Sedang / Kuat" tidak memberi tahu apa yang harus diperbaiki. Tiga
 * ruas yang masing-masing mewakili satu syarat — panjang, ada huruf, ada
 * angka — menjawabnya tanpa kalimat tambahan.
 *
 * aria-hidden: isinya murni pengulangan visual dari keterangan di atas kolom,
 * dan pembaca layar sudah membacakan keterangan itu.
 */
function Strength({ password, minLength }: { password: string; minLength: number }) {
  const met = [password.length >= minLength, /[a-zA-Z]/.test(password), /\d/.test(password)]
    .filter(Boolean).length;

  return (
    <div className="mt-2 flex gap-1.5" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={`h-[3px] flex-1 rounded-full transition-colors duration-200 ${
            i < met ? "bg-jne-red" : "bg-jne-border"
          }`}
        />
      ))}
    </div>
  );
}

/**
 * Menerjemahkan saran dari server menjadi tautan yang bisa diklik.
 *
 * Komponen, bukan fungsi biasa: teksnya perlu ikut berganti bahasa, dan hook
 * penerjemah hanya boleh dipanggil dari dalam komponen.
 */
function ActionLink({ err, typedEmail }: { err: AuthError; typedEmail: string }) {
  const { t } = useI18n();
  const email = encodeURIComponent(err.email ?? typedEmail);

  switch (err.action) {
    // Pesannya menyebut dua jalan, masuk atau "Lupa password", jadi keduanya
    // diberi tautan.
    case "login":
      return (
        <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          <Link href={`/supplier/login?email=${email}`} className="font-bold text-jne-red underline">
            {t("Masuk dengan email ini")}
          </Link>
          <Link href="/supplier/forgot-password" className="font-bold text-jne-red underline">
            {t("Lupa password?")}
          </Link>
        </span>
      );
    case "verify":
      return (
        <Link href={`/supplier/activate?email=${email}`} className="mt-2 block font-bold text-jne-red underline">
          {t("Masukkan kode aktivasi")}
        </Link>
      );
    case "reset":
      return (
        <Link href="/supplier/forgot-password" className="mt-2 block font-bold text-jne-red underline">
          {t("Buat password lewat Lupa password")}
        </Link>
      );
    default:
      return null;
  }
}
