"use client";

// Halaman membuat password baru, dibuka dari tautan di email reset password.
// Setelah berhasil, supplier langsung masuk tanpa perlu login ulang.

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { resetPassword } from "../../../lib/vendorAuth";

export default function ResetPasswordPage() {
  // useSearchParams butuh Suspense boundary saat halaman di-prerender.
  return (
    <Suspense fallback={<Shell><p className="text-sm text-zinc-500">Memuat…</p></Shell>}>
      <ResetForm />
    </Suspense>
  );
}

function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!token) {
    return (
      <Shell>
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-jne-red">
          Tautan reset tidak lengkap. Silakan minta tautan baru dari halaman masuk.
        </p>
        <BackLink />
      </Shell>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setError("Konfirmasi password tidak sama.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await resetPassword(token, password);
      router.replace("/vendor");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengatur ulang password");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <h1 className="text-lg font-bold text-jne-navy">Buat Password Baru</h1>
      <p className="mt-1 text-xs text-zinc-400">
        Masukkan password baru untuk akun Portal Supplier Anda.
      </p>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-jne-red">
          {error}
        </div>
      )}

      <form onSubmit={submit} className="mt-4 flex flex-col gap-3 text-left">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-zinc-500">Password Baru</span>
          <input
            type="password"
            required
            className={inputCls}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            autoFocus
          />
          <p className="mt-1 text-[11px] text-zinc-400">Minimal 8 karakter, mengandung huruf dan angka.</p>
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-zinc-500">Ulangi Password Baru</span>
          <input
            type="password"
            required
            className={inputCls}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
          />
        </label>

        <button
          type="submit"
          disabled={busy}
          className="mt-2 rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark disabled:opacity-50"
        >
          {busy ? "Menyimpan…" : "Simpan & Masuk"}
        </button>
      </form>

      <BackLink />
    </Shell>
  );
}

const inputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4">
      <div className="w-full max-w-sm rounded-2xl border border-jne-border bg-white p-8 text-center shadow-md">
        <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="mx-auto h-11 w-auto" />
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/vendor" className="mt-5 inline-block text-xs font-semibold text-jne-navy hover:underline">
      ← Kembali ke halaman masuk
    </Link>
  );
}
