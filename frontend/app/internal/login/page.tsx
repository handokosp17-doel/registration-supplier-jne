"use client";

// /admin/login — masuk untuk staf JNE (admin, procurement, tax, treasury).

import { Suspense, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import PasswordField from "@/components/PasswordField";
import { useRouter, useSearchParams } from "next/navigation";
import { hasAdminSession, markAdminSession, restoreAdminSession, safeStaffNext } from "@/lib/adminAuth";
import { staffUrl } from "@/lib/staffPath";
import { apiFetch } from "@/lib/apiBase";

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
  const [username, setUsername] = useState(params.get("username") ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Halaman ini menahan formnya sampai server menjawab apakah peramban ini
  // masih masuk — supaya staf yang masih masuk tidak melihat form login
  // sekilas lalu dipindahkan.
  const [checking, setChecking] = useState(true);

  const next = params.get("next");
  // Tujuan sesudah masuk: halaman yang tadi dibuka (bila aman), atau dashboard.
  const tujuan = (mustChange: boolean) =>
    mustChange ? staffUrl("/change-password") : (safeStaffNext(next) ?? staffUrl(""));

  // Staf yang masih masuk dan membuka alamat login tidak dikeluarkan: sesinya
  // ditanyakan ke server, dan yang masih sah diantar ke dashboard. Sesudah
  // aktivasi tidak ditanya — yang membuka tautan aktivasi hendak masuk
  // sebagai akun barunya, bukan melanjutkan sesi siapa pun yang tertinggal.
  const activated = params.get("activated") === "1";
  useEffect(() => {
    if (activated) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setChecking(false);
      return;
    }
    let alive = true;
    void restoreAdminSession().then((sesi) => {
      if (!alive) return;
      if (sesi) router.replace(tujuan(sesi.mustChangePassword));
      else setChecking(false);
    });
    return () => {
      alive = false;
    };
    // tujuan dibaca dari next, yang sudah menjadi dependensi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activated, next, router]);

  // ?expired=1 dipasang oleh guard saat sesi ditolak server.
  const expired = params.get("expired") === "1" && !hasAdminSession();
  // Dipasang halaman aktivasi dan halaman ganti password sesudah berhasil.
  const notice =
    params.get("activated") === "1"
      ? t("Akun Anda sudah aktif. Masuk dengan password dari email, lalu buat password Anda sendiri.")
      : params.get("changed") === "1"
        ? t("Password Anda sudah diganti. Silakan masuk dengan password baru.")
        : "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t("Login gagal"));

      markAdminSession();
      router.replace(tujuan(Boolean(data.must_change_password)));
      return;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Login gagal. Pastikan backend berjalan."));
      setBusy(false);
    }
  };

  if (checking) return null;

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
            <div className="mb-4 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2.5 text-xs font-medium text-warning-800">
              {t("Sesi Anda sudah berakhir. Silakan masuk lagi.")}
            </div>
          )}

          {notice && !error && (
            <div className="mb-4 rounded-lg border border-success-200 bg-success-50 px-3 py-2.5 text-xs font-medium leading-relaxed text-success-800">
              {notice}
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg border border-danger-200 bg-danger-50 px-3 py-2.5 text-xs font-medium text-jne-red">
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
                autoFocus={!username}
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">{t("Password")}</span>
              <PasswordField
                value={password}
                onChange={setPassword}
                className={inputCls}
                autoComplete="current-password"
                autoFocus={!!username}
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
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";
