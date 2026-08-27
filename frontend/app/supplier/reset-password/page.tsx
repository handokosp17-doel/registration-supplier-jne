"use client";

// /supplier/reset-password?token=… — buat password baru dari tautan di email.
//
// Ini satu-satunya alur yang masih memakai tautan, bukan kode ketik: tautannya
// memang harus mengantar pengguna ke halaman pembuatan password.

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import AuthShell, { Labeled, SubmitButton, authInputCls } from "../AuthShell";
import { resetPassword } from "@/lib/vendorAuth";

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

  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!token) {
    return (
      <AuthShell
        title={t("Tautan Tidak Lengkap")}
        subtitle={t("Tautan reset password tidak berisi kode yang diperlukan.")}
        error={t("Silakan minta tautan baru dari halaman lupa password.")}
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
      // Reset password sekaligus memberi sesi — pemilik tautan sudah terbukti
      // bisa membuka inbox-nya, dan dia baru saja mengetik password barunya.
      await resetPassword(token, password);
      router.replace("/supplier");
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
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Labeled label={t("Password Baru")} hint={t("Minimal 8 karakter, mengandung huruf dan angka.")}>
          <input
            type="password"
            required
            autoFocus
            className={authInputCls}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        </Labeled>

        <Labeled label={t("Ulangi Password Baru")}>
          <input
            type="password"
            required
            className={authInputCls}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
          />
        </Labeled>

        <SubmitButton busy={busy}>{t("Simpan & Masuk")}</SubmitButton>
      </form>
    </AuthShell>
  );
}
