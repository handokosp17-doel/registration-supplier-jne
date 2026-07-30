"use client";

// /supplier/forgot-password — minta tautan untuk membuat password baru.
//
// Respons server selalu netral: pesannya sama baik email terdaftar maupun tidak,
// supaya halaman ini tidak bisa dipakai menguji email mana yang punya akun.

import { useState } from "react";
import Link from "next/link";
import AuthShell, { Labeled, SubmitButton, authInputCls } from "../AuthShell";
import { requestPasswordReset } from "@/lib/vendorAuth";

export default function SupplierForgotPasswordPage() {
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
      setError(err instanceof Error ? err.message : "Gagal mengirim tautan reset");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Lupa Password"
      subtitle="Masukkan email Anda. Kami akan mengirim tautan untuk membuat password baru."
      notice={notice}
      error={error}
      footer={
        <Link href="/supplier/login" className="font-bold text-jne-red hover:underline">
          ← Kembali ke halaman masuk
        </Link>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Labeled label="Email">
          <input
            type="email"
            required
            autoFocus
            className={authInputCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nama@perusahaan.co.id"
            autoComplete="email"
          />
        </Labeled>

        <SubmitButton busy={busy}>Kirim Tautan Reset</SubmitButton>
      </form>
    </AuthShell>
  );
}
