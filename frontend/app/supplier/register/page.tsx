"use client";

// /supplier/register — buat akun baru.
//
// Pendaftaran tidak pernah langsung memberi sesi. Kalau server mewajibkan
// aktivasi, pengguna diantar ke /supplier/activate; kalau tidak, ke halaman masuk.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AuthShell, { GoogleButton, Labeled, SubmitButton, authInputCls } from "../AuthShell";
import { AuthError, AuthOptions, fetchAuthOptions, registerWithPassword } from "@/lib/vendorAuth";

export default function SupplierRegisterPage() {
  const router = useRouter();

  const [options, setOptions] = useState<AuthOptions | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorAction, setErrorAction] = useState<React.ReactNode>(null);

  useEffect(() => {
    fetchAuthOptions().then(setOptions).catch(() => setOptions(null));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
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
      setError(err instanceof Error ? err.message : "Pendaftaran gagal. Silakan coba lagi.");
      if (err instanceof AuthError) setErrorAction(actionLink(err, email));
      setBusy(false);
    }
  };

  const minLength = options?.min_password_length ?? 8;
  const domains = options?.allowed_email_domains ?? [];

  return (
    <AuthShell
      title="Daftar Akun Supplier"
      subtitle="Buat akun untuk mulai mengisi formulir registrasi supplier."
      error={error}
      errorAction={errorAction}
      footer={
        <>
          Sudah punya akun?{" "}
          <Link href="/supplier/login" className="font-bold text-jne-red hover:underline">
            Masuk di sini
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Labeled label="Nama / Nama Perusahaan">
          <input
            className={authInputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="PT Contoh Sejahtera"
            autoComplete="organization"
            autoFocus
          />
        </Labeled>

        <Labeled
          label="Email"
          hint={domains.length > 0 ? `Domain yang diizinkan: ${domains.join(", ")}` : undefined}
        >
          <input
            type="email"
            required
            className={authInputCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nama@perusahaan.co.id"
            autoComplete="email"
          />
        </Labeled>

        <Labeled label="Password" hint={`Minimal ${minLength} karakter, mengandung huruf dan angka.`}>
          <input
            type="password"
            required
            className={authInputCls}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        </Labeled>

        <SubmitButton busy={busy}>Daftar</SubmitButton>
      </form>

      <GoogleButton enabled={Boolean(options?.google)} />
    </AuthShell>
  );
}

/** actionLink menerjemahkan saran dari server menjadi tautan yang bisa diklik. */
function actionLink(err: AuthError, typedEmail: string): React.ReactNode {
  const email = encodeURIComponent(err.email ?? typedEmail);

  switch (err.action) {
    case "login":
      return (
        <Link href={`/supplier/login?email=${email}`} className="mt-2 block font-bold text-jne-red underline">
          Masuk dengan email ini
        </Link>
      );
    case "verify":
      return (
        <Link href={`/supplier/activate?email=${email}`} className="mt-2 block font-bold text-jne-red underline">
          Masukkan kode aktivasi
        </Link>
      );
    case "google":
      return (
        <a href="/api/auth/google/start" className="mt-2 block font-bold text-jne-red underline">
          Masuk dengan Google
        </a>
      );
    default:
      return null;
  }
}
