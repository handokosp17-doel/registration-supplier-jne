"use client";

// /supplier/activate — masukkan kode aktivasi 6 digit dari email.
//
// Aktivasi tidak menerbitkan sesi: setelah akun aktif, pengguna diarahkan ke
// halaman masuk. Jadi tidak ada jalan masuk yang melewati form login.

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import AuthShell, { Labeled, SubmitButton, authInputCls } from "../AuthShell";
import { AuthError, resendVerification, verifyAccountCode } from "@/lib/vendorAuth";
import { useI18n } from "@/lib/i18n";

const CODE_LENGTH = 6;

export default function SupplierActivatePage() {
  return (
    <Suspense fallback={null}>
      <ActivateForm />
    </Suspense>
  );
}

function ActivateForm() {
  const router = useRouter();
  const { t, tf } = useI18n();
  const params = useSearchParams();

  const [email, setEmail] = useState(params.get("email") ?? "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorAction, setErrorAction] = useState<React.ReactNode>(null);
  const [notice, setNotice] = useState(initialNotice(params.get("sent"), params.get("pending")));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setErrorAction(null);
    setNotice("");

    try {
      await verifyAccountCode(email, code);
      router.replace(`/supplier/login?email=${encodeURIComponent(email)}&activated=1`);
      return;
    } catch (err) {
      // Akun ternyata sudah aktif: antar ke halaman masuk, jangan biarkan
      // pengguna terus mencoba kode yang tidak lagi ada.
      if (err instanceof AuthError && err.action === "login") {
        router.replace(`/supplier/login?email=${encodeURIComponent(email)}&activated=1`);
        return;
      }
      setError(err instanceof Error ? err.message : t("Aktivasi gagal. Silakan coba lagi."));
      if (err instanceof AuthError && err.action === "resend") {
        setErrorAction(
          <button onClick={resend} className="mt-2 block font-bold text-jne-red underline">
            Kirim kode baru
          </button>
        );
      }
      setBusy(false);
    }
  };

  async function resend() {
    setBusy(true);
    setError("");
    setErrorAction(null);
    try {
      const result = await resendVerification(email);
      setNotice(result.message);
      setCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Gagal mengirim ulang kode"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title={t("Aktivasi Akun")}
      subtitle={
        tf("Masukkan {n} angka yang kami kirim ke {email}.", {
          n: CODE_LENGTH,
          email: email || t("email Anda"),
        })
      }
      notice={notice && t(notice)}
      error={error}
      errorAction={errorAction}
      footer={
        <>
          {t("Sudah aktif?")}{" "}
          <Link href="/supplier/login" className="font-bold text-jne-red hover:underline">
            {t("Masuk di sini")}
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        {/* Email bisa diubah supaya halaman ini tetap berguna kalau dibuka langsung. */}
        <Labeled label={t("Email")}>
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

        <Labeled
          label={tf("Kode Aktivasi ({n} angka)", { n: CODE_LENGTH })}
          hint={t("Kode berlaku 24 jam. Salah 5 kali membuat kode hangus dan Anda perlu meminta yang baru.")}
        >
          <input
            required
            autoFocus
            className="w-full rounded-lg border border-jne-border bg-white px-3 py-3 text-center font-mono text-2xl tracking-[0.4em] text-jne-navy focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
          />
        </Labeled>

        <SubmitButton busy={busy} disabled={code.length < CODE_LENGTH || !email}>
          {t("Aktifkan Akun")}
        </SubmitButton>
      </form>

      <button
        onClick={resend}
        disabled={busy || !email}
        className="mt-3 w-full text-center text-xs font-semibold text-zinc-500 hover:text-jne-navy disabled:opacity-50"
      >
        {t("Tidak menerima kode? Kirim ulang")}
      </button>
    </AuthShell>
  );
}

function initialNotice(sent: string | null, pending: string | null): string {
  if (sent === "1") return "Kami sudah mengirim kode aktivasi ke email Anda. Cek inbox, lalu masukkan kodenya di bawah.";
  if (pending === "1") return "Akun Anda belum aktif. Masukkan kode aktivasi dari email untuk melanjutkan.";
  return "";
}
