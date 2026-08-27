"use client";

// /supplier/forgot-password — minta tautan untuk membuat password baru.
//
// Respons server selalu netral: pesannya sama baik email terdaftar maupun tidak,
// supaya halaman ini tidak bisa dipakai menguji email mana yang punya akun.

import { useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import AuthShell, { Labeled, SubmitButton, authInputCls } from "../AuthShell";
import { requestPasswordReset } from "@/lib/vendorAuth";

export default function SupplierForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await requestPasswordReset(email);
      setNotice(result.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Gagal mengirim tautan reset"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title={t("Lupa Password")}
      subtitle={t("Masukkan email Anda. Kami akan mengirim tautan untuk membuat password baru.")}
      notice={notice}
      error={error}
      footer={
        <Link href="/supplier/login" className="font-bold text-jne-red hover:underline">
          {t("← Kembali ke halaman masuk")}
        </Link>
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

        <SubmitButton busy={busy}>{t("Kirim Tautan Reset")}</SubmitButton>
      </form>
    </AuthShell>
  );
}
