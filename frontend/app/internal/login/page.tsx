"use client";

// /admin/login — masuk untuk staf JNE (admin, procurement, tax, treasury).

import { Suspense, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { useRouter, useSearchParams } from "next/navigation";
import { getAdminToken, saveAdminToken } from "@/lib/adminAuth";
import { staffUrl } from "@/lib/staffPath";
import { apiUrl } from "@/lib/apiBase";

export default function AdminLoginPage() {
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
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // ?expired=1 dipasang oleh guard saat sesi ditolak server.
  const expired = params.get("expired") === "1" && !getAdminToken();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl("/api/auth/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t("Login gagal"));

      saveAdminToken(data.token);
      router.replace(staffUrl());
      return;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Login gagal. Pastikan backend berjalan."));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4 py-10">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="rounded-2xl border border-jne-border bg-white p-6 shadow-md sm:p-8">
          <div className="mb-6 flex flex-col items-center text-center">
            <Link href="/" aria-label={t("Beranda")}>
              <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-11 w-auto" />
            </Link>
            <h1 className="mt-4 text-lg font-bold text-jne-navy">{t("Dashboard Staf JNE")}</h1>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              {t("Verifikasi registrasi supplier. Khusus akun internal JNE.")}
            </p>
          </div>

          {expired && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-800">
              {t("Sesi Anda sudah berakhir. Silakan masuk lagi.")}
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-jne-red">
              {error}
            </div>
          )}

          <form onSubmit={submit} className="flex flex-col gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">{t("Username")}</span>
              <input
                className={inputCls}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                placeholder="jne_procurement"
                autoFocus
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">{t("Password")}</span>
              <input
                type="password"
                className={inputCls}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </label>

            <button
              type="submit"
              disabled={busy || !username || !password}
              className="mt-2 rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow disabled:opacity-50"
            >
              {busy ? t("Masuk…") : t("Masuk")}
            </button>
          </form>
        </div>

        <p className="mt-4 text-center text-xs text-zinc-400">
          {t("Supplier?")}{" "}
          <Link href="/supplier/login" className="font-semibold text-jne-navy hover:underline">
            {t("Masuk ke portal supplier →")}
          </Link>
        </p>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";
