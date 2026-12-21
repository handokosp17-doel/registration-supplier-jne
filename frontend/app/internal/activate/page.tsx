"use client";

// /<staff>/activate?token=… — dibuka dari tautan di email akun staf.
//
// Satu halaman untuk dua keperluan: aktivasi akun baru, dan reset password
// yang dikirim superadmin. Keduanya berakhir sama — pemilik akun membuat
// passwordnya sendiri di sini. Tidak ada password default yang dikirim lewat
// email, jadi rekan yang tahu username-nya tidak bisa mendahului pemiliknya.
//
// Tautannya diperiksa begitu halaman terbuka, supaya tautan yang mati
// diberitahukan sebelum password diketik dua kali.

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PasswordField from "@/components/PasswordField";
import { apiFetch } from "@/lib/apiBase";
import { staffUrl } from "@/lib/staffPath";
import { useI18n } from "@/lib/i18n";
import { fetchAuthOptions } from "@/lib/vendorAuth";
import StaffAuthCard, { staffButtonCls, staffInputCls } from "../StaffAuthCard";

type LinkInfo = { username: string; purpose: "activate" | "reset" };

export default function StaffActivatePage() {
  return (
    <Suspense fallback={null}>
      <Activate />
    </Suspense>
  );
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new LinkError(data.error || "Terjadi kesalahan pada server", res.status);
  return data as T;
}

class LinkError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function Activate() {
  const router = useRouter();
  const { t, tf } = useI18n();
  const token = useSearchParams().get("token") ?? "";
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [invalid, setInvalid] = useState(token ? "" : "Tautan tidak lengkap. Buka tautan langsung dari email Anda.");
  const [minLength, setMinLength] = useState(8);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;
    let alive = true;
    fetchJson<LinkInfo>(`/api/auth/staff/activation-info?token=${encodeURIComponent(token)}`)
      .then((d) => alive && setInfo(d))
      .catch((err) => {
        if (!alive) return;
        // Hanya penolakan dari server yang berarti tautannya mati; gagal
        // jaringan tidak boleh membuat tautan yang masih sah tampak hangus.
        if (err instanceof LinkError && err.status === 400) setInvalid(err.message);
        else setError(err instanceof Error ? err.message : "Terjadi kesalahan pada server");
      });
    fetchAuthOptions()
      .then((o) => alive && setMinLength(o.min_password_length))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [token]);

  const reset = info?.purpose === "reset";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setError(t("Konfirmasi password tidak sama dengan password di atas."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const d = await fetchJson<{ username: string; purpose: string }>("/api/auth/staff/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const flag = d.purpose === "reset" ? "changed=1" : "activated=1";
      router.replace(staffUrl(`/login?${flag}&username=${encodeURIComponent(d.username ?? "")}`));
    } catch (err) {
      if (err instanceof LinkError && err.status === 400 && /^Tautan /.test(err.message)) setInvalid(err.message);
      else setError(err instanceof Error ? err.message : "Terjadi kesalahan pada server");
      setBusy(false);
    }
  };

  if (invalid) {
    return (
      <StaffAuthCard title={t("Tautan Tidak Berlaku")} subtitle={t("Akun Anda belum bisa diproses lewat tautan ini.")} error={invalid}>
        <Link href={staffUrl("/login")} className={`block ${staffButtonCls}`}>
          {t("Ke halaman masuk")}
        </Link>
      </StaffAuthCard>
    );
  }

  if (!info) {
    return <StaffAuthCard title={t("Memeriksa tautan…")} subtitle="" error={error} />;
  }

  return (
    <StaffAuthCard
      title={reset ? t("Buat Password Baru") : t("Aktivasi Akun Staf")}
      subtitle={
        reset
          ? t("Password lama Anda berhenti berlaku begitu password baru disimpan, dan sesi di perangkat lain ikut berakhir.")
          : t("Buat password Anda sendiri untuk mengaktifkan akun.")
      }
      error={error}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="rounded-lg border border-jne-border bg-jne-bg/60 px-3 py-2 text-xs text-zinc-500">
          {t("Username")}: <span className="font-bold text-jne-navy">{info.username}</span>
        </div>
        {/* Untuk pengelola password di peramban: password baru disimpan
            bersama username yang benar. */}
        <input type="text" name="username" autoComplete="username" value={info.username} readOnly hidden />

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-zinc-500">{t("Password Baru")}</span>
          <PasswordField
            value={password}
            onChange={setPassword}
            className={staffInputCls}
            autoComplete="new-password"
            autoFocus
          />
          <span className="mt-1 block text-[11px] leading-relaxed text-zinc-400">
            {tf("Minimal {n} karakter, mengandung huruf dan angka.", { n: minLength })}
          </span>
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-zinc-500">{t("Ulangi Password Baru")}</span>
          <PasswordField value={confirm} onChange={setConfirm} className={staffInputCls} autoComplete="new-password" />
        </label>

        <button type="submit" disabled={busy || !password || !confirm} className={staffButtonCls}>
          {busy ? t("Menyimpan…") : reset ? t("Simpan Password Baru") : t("Aktifkan Akun")}
        </button>
      </form>
    </StaffAuthCard>
  );
}
