"use client";

// /<staff>/change-password — ganti password staf.
//
// Dua jalan masuk ke sini: dipaksa, untuk akun baru yang masih memakai password
// default (backend menolak rute lain sampai ini selesai), dan sukarela, dari
// tombol di dashboard. Sesudah berhasil, sesinya diakhiri server dan pemiliknya
// masuk lagi dengan password barunya.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PasswordField from "@/components/PasswordField";
import { adminJson, changeStaffPassword, isSessionExpired } from "@/lib/adminAuth";
import { useAdminGuard } from "@/lib/useAuthGuard";
import { staffUrl } from "@/lib/staffPath";
import { StaffIdentity } from "@/lib/types";
import StaffAuthCard, { staffButtonCls, staffInputCls } from "../StaffAuthCard";

export default function StaffChangePasswordPage() {
  const guard = useAdminGuard();
  if (guard === "checking") return null;
  return <ChangePasswordForm />;
}

function ChangePasswordForm() {
  const router = useRouter();
  const [me, setMe] = useState<StaffIdentity | null>(null);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    adminJson<StaffIdentity>("/api/auth/me")
      .then(setMe)
      .catch((err) => {
        if (isSessionExpired(err)) router.replace(staffUrl("/login?expired=1"));
      });
  }, [router]);

  const forced = me?.must_change_password === true;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setError("Konfirmasi password tidak sama.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await changeStaffPassword(current, password);
    } catch (err) {
      if (isSessionExpired(err)) {
        router.replace(staffUrl("/login?expired=1"));
        return;
      }
      setError(err instanceof Error ? err.message : "Gagal mengganti password");
      setBusy(false);
      return;
    }
    router.replace(staffUrl(`/login?changed=1&username=${encodeURIComponent(me?.username ?? "")}`));
  };

  return (
    <StaffAuthCard
      title="Ganti Password"
      subtitle={
        forced
          ? "Akun Anda masih memakai password default dari email. Buat password Anda sendiri untuk mulai bekerja."
          : `Ganti password akun ${me?.username ?? "Anda"}.`
      }
      error={error}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-zinc-500">
            {forced ? "Password default (dari email)" : "Password saat ini"}
          </span>
          <PasswordField
            value={current}
            onChange={setCurrent}
            className={staffInputCls}
            autoComplete="current-password"
            autoFocus
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-zinc-500">Password baru</span>
          <PasswordField value={password} onChange={setPassword} className={staffInputCls} autoComplete="new-password" />
          <span className="mt-1 block text-[11px] leading-relaxed text-zinc-400">
            Minimal 8 karakter, mengandung huruf dan angka, dan berbeda dari password default.
          </span>
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-zinc-500">Ulangi password baru</span>
          <PasswordField value={confirm} onChange={setConfirm} className={staffInputCls} autoComplete="new-password" />
        </label>

        <button type="submit" disabled={busy || !current || !password || !confirm} className={staffButtonCls}>
          {busy ? "Menyimpan…" : "Simpan Password Baru"}
        </button>

        {/* Yang dipaksa ke sini tidak punya tempat untuk kembali — dashboard
            menolaknya sampai password diganti. */}
        {me && !forced && (
          <Link
            href={staffUrl()}
            className="text-center text-xs font-semibold text-zinc-500 transition-colors hover:text-jne-navy"
          >
            Batal, kembali ke dashboard
          </Link>
        )}
      </form>
    </StaffAuthCard>
  );
}
