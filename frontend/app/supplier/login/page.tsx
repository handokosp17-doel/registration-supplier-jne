"use client";

// /supplier/login — masuk dengan email + password.

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import AuthShell, { GoogleButton, Labeled, PasswordInput, SubmitButton, authInputCls } from "../AuthShell";
import { AuthError, AuthOptions, fetchAuthOptions, loginWithPassword } from "@/lib/vendorAuth";

export default function SupplierLoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();

  const { t } = useI18n();
  const [options, setOptions] = useState<AuthOptions | null>(null);
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // ?activated=1 datang dari halaman aktivasi, ?reset=1 dari reset password.
  const notice =
    params.get("activated") === "1"
      ? t("Akun Anda sudah aktif. Silakan masuk dengan email dan password Anda.")
      : params.get("registered") === "1"
        ? t("Pendaftaran berhasil. Silakan masuk dengan email dan password Anda.")
        : params.get("reset") === "1"
          ? t("Password Anda sudah diganti. Silakan masuk memakai password yang baru.")
          : undefined;

  useEffect(() => {
    fetchAuthOptions().then(setOptions).catch(() => setOptions(null));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const hasil = await loginWithPassword(email, password);
      // Akun yang dibuatkan tim internal masuk dengan password acak yang pernah
      // melewati inbox. Portalnya tidak dibuka sebelum pemiliknya memilih
      // password sendiri — backend pun menolak permintaan lain sampai itu.
      router.replace(hasil.mustChangePassword ? "/supplier/change-password" : "/supplier");
    } catch (err) {
      // Akun belum aktif: antar langsung ke halaman aktivasi, bukan hanya menolak.
      if (err instanceof AuthError && err.action === "verify") {
        router.push(`/supplier/activate?email=${encodeURIComponent(err.email ?? email)}&pending=1`);
        return;
      }
      setError(err instanceof Error ? err.message : t("Gagal masuk. Silakan coba lagi."));
      setBusy(false);
      return;
    }
    setBusy(false);
  };

  return (
    <AuthShell
      title={t("Portal Supplier")}
      subtitle={t("Masuk untuk mendaftar sebagai supplier JNE dan memantau status registrasi Anda.")}
      notice={notice}
      error={error}
      footer={
        <>
          {t("Belum punya akun?")}{" "}
          <Link href="/supplier/register" className="font-bold text-jne-red hover:underline">
            {t("Daftar sekarang")}
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Labeled label={t("Email")}>
          <input
            type="email"
            required
            autoFocus
            className={authInputCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("nama@perusahaan.co.id")}
            autoComplete="email"
          />
        </Labeled>

        <Labeled label={t("Password")}>
          <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" />
        </Labeled>

        <SubmitButton busy={busy}>{t("Masuk")}</SubmitButton>
      </form>

      <div className="mt-3 flex flex-col gap-1.5 text-center text-xs">
        <Link href="/supplier/forgot-password" className="font-semibold text-zinc-400 hover:text-jne-navy">
          {t("Lupa password?")}
        </Link>
      </div>

      <GoogleButton enabled={Boolean(options?.google)} />
    </AuthShell>
  );
}
