"use client";

// /supplier/reset-password?token=… — buat password baru dari tautan di email.
//
// Ini satu-satunya alur yang masih memakai tautan, bukan kode ketik: tautannya
// memang harus mengantar pengguna ke halaman pembuatan password.

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import AuthShell, { Labeled, PasswordInput, SubmitButton } from "../AuthShell";
import { AuthError, fetchAuthOptions, resetPassword, resetTokenInfo } from "@/lib/vendorAuth";

export default function SupplierResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetForm />
    </Suspense>
  );
}

function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";

  const { t, tf } = useI18n();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [minLength, setMinLength] = useState(8);
  /**
   * Email pemilik tautan, dibaca dari servernya.
   *
   * Tautan reset sering tergeletak lama di inbox, dan sebagian orang punya
   * lebih dari satu akun. Tanpa menyebutkan akunnya, password baru diketik
   * tanpa tahu akun mana yang akan berubah — dan itu baru ketahuan saat gagal
   * masuk.
   */
  const [account, setAccount] = useState("");
  /**
   * Pesan server bila tautannya tidak berlaku (palsu, sudah dipakai, atau
   * kedaluwarsa). Terisi → formulir diganti halaman "minta tautan baru".
   *
   * Diberitahukan saat halaman dibuka, bukan setelah pengguna mengetik
   * password dua kali. Halaman penggantinya punya jalan keluar (tautan ke
   * Lupa password), jadi tidak ada halaman buntu. Gagal jaringan TIDAK masuk
   * ke sini: yang tidak diketahui tidak dianggap tidak berlaku, dan
   * formulirnya tetap ditampilkan.
   */
  const [invalidLink, setInvalidLink] = useState("");

  useEffect(() => {
    fetchAuthOptions()
      .then((o) => o.min_password_length > 0 && setMinLength(o.min_password_length))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    resetTokenInfo(token)
      .then((info) => alive && setAccount(info.email))
      .catch((err) => {
        if (alive && err instanceof AuthError) setInvalidLink(err.message);
      });
    return () => {
      alive = false;
    };
  }, [token]);

  if (!token || invalidLink) {
    return (
      <AuthShell
        title={token ? t("Tautan Tidak Berlaku") : t("Tautan Tidak Lengkap")}
        subtitle={
          token
            ? t("Tautan ini sudah dipakai, sudah kedaluwarsa, atau sudah diganti tautan yang lebih baru.")
            : t("Tautan reset password tidak berisi kode yang diperlukan.")
        }
        error={invalidLink || t("Silakan minta tautan baru dari halaman lupa password.")}
        footer={
          <Link href="/supplier/forgot-password" className="font-bold text-jne-red hover:underline">
            {t("Minta tautan baru")}
          </Link>
        }
      >
        <></>
      </AuthShell>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setError(t("Konfirmasi password tidak sama."));
      return;
    }

    setBusy(true);
    setError("");
    try {
      // Tidak memberi sesi: pengguna masuk sendiri dengan password barunya.
      // Alasannya ada di lib/vendorAuth.ts dan di handler servernya.
      const { email } = await resetPassword(token, password);
      router.replace(`/supplier/login?email=${encodeURIComponent(email)}&reset=1`);
      return;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Gagal mengatur ulang password"));
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title={t("Buat Password Baru")}
      subtitle={t("Masukkan password baru untuk akun Portal Supplier Anda.")}
      error={error}
      footer={
        <Link href="/supplier/login" className="font-bold text-jne-red hover:underline">
          {t("← Kembali ke halaman masuk")}
        </Link>
      }
    >
      {account && (
        <p className="mb-3 rounded-lg border border-jne-border bg-jne-bg/60 px-3 py-2 text-xs text-zinc-600">
          {t("Password yang diubah adalah milik akun:")}{" "}
          <span className="font-bold text-jne-navy">{account}</span>
        </p>
      )}

      <form onSubmit={submit} className="flex flex-col gap-3">
        <Labeled
          label={t("Password Baru")}
          hint={tf("Minimal {n} karakter, mengandung huruf dan angka, dan harus berbeda dari password lama Anda.", { n: minLength })}
        >
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" autoFocus />
        </Labeled>

        <Labeled label={t("Ulangi Password Baru")}>
          <PasswordInput
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            invalid={confirm.length > 0 && confirm !== password}
          />
        </Labeled>

        <SubmitButton busy={busy} disabled={password.length === 0 || confirm !== password}>
          {t("Simpan Password Baru")}
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
