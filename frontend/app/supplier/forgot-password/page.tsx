"use client";

// /supplier/forgot-password — minta tautan untuk membuat password baru.
//
// Respons server selalu netral: pesannya sama baik email terdaftar maupun tidak,
// supaya halaman ini tidak bisa dipakai menguji email mana yang punya akun.
// Karena itu kalimatnya bersyarat ("Jika email ini terdaftar, …"), bukan
// "sudah dikirim" yang tidak benar bagi email yang belum terdaftar.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import AuthShell, { Labeled, SubmitButton, authInputCls } from "../AuthShell";
import { AuthError, requestPasswordReset } from "@/lib/vendorAuth";

/**
 * Jeda bawaan sebelum tombolnya boleh ditekan lagi, dalam detik. Hanya
 * cadangan: jawaban server membawa angkanya sendiri.
 */
const RESET_COOLDOWN_SECONDS = 120;

export default function SupplierForgotPasswordPage() {
  const { t, tf } = useI18n();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  /**
   * Sisa jeda sebelum boleh meminta lagi, dalam detik.
   *
   * Server tidak mengirim email baru selama jedanya berjalan, jadi tombol yang
   * tetap menyala hanya memberi kesan "terkirim lagi" padahal tidak. Jedanya
   * berlaku sama untuk email terdaftar maupun tidak, sehingga tidak
   * membocorkan apa pun.
   */
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await requestPasswordReset(email);
      setNotice(result.message);
      setCooldown(result.retry_after ?? RESET_COOLDOWN_SECONDS);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Gagal mengirim tautan reset"));
      if (err instanceof AuthError && err.retryAfter) setCooldown(err.retryAfter);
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

        <SubmitButton busy={busy} disabled={cooldown > 0}>
          {cooldown > 0 ? tf("Kirim ulang dalam {n} detik", { n: cooldown }) : t("Kirim Tautan Reset")}
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
