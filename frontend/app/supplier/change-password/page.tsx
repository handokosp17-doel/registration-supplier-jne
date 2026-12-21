"use client";

// /supplier/change-password — ganti password akun supplier.
//
// Dipakai dua jenis akun, dan kalimatnya mengikuti jenisnya:
//
//   - Akun yang dibuatkan tim internal (must_change_password). Registrasinya
//     bisa masuk tanpa suppliernya pernah menyentuh portal: diketik tim
//     internal, atau ditarik dari berkas impor. Akunnya dibuatkan dari email di
//     data itu, dengan password acak yang dikirim ke alamat tersebut — dan
//     password itu pernah melewati inbox dalam bentuk terbaca. Selama password
//     itu masih berlaku, siapa pun yang membaca email tersebut adalah pemilik
//     akun ini, jadi portalnya tidak dibuka sebelum penggantinya dipilih
//     sendiri. Backend menolak permintaan lain dari akun yang masih ditandai
//     wajib ganti, jadi melewatinya lewat URL tidak membawa ke mana-mana.
//
//   - Akun biasa, yang membuka halaman ini dari tautan "Ganti Password" di
//     portal. Yang diminta adalah password saat ini, bukan "password
//     sementara" yang tidak pernah mereka terima.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import AuthShell, { Labeled, PasswordInput, SubmitButton } from "../AuthShell";
import {
  changeOwnPassword,
  clearVendorSession,
  fetchAuthOptions,
  getVendorProfile,
  hasVendorSession,
  vendorJson,
} from "@/lib/vendorAuth";

export default function SupplierChangePasswordPage() {
  const router = useRouter();
  const { t, tf } = useI18n();

  const [account, setAccount] = useState("");
  /** null = belum diketahui (profil sedang dibaca). */
  const [mustChange, setMustChange] = useState<boolean | null>(null);
  const [minLength, setMinLength] = useState(8);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Akunnya disebutkan di layar. Password sementara datang lewat email, dan
  // sebagian orang memegang lebih dari satu alamat — tanpa menyebutkan akun
  // mana yang sedang diubah, yang diketik di sini bisa salah sasaran dan baru
  // ketahuan saat gagal masuk.
  useEffect(() => {
    if (!hasVendorSession()) {
      router.replace("/supplier/login");
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAccount(getVendorProfile()?.email ?? "");

    // Jenis akunnya dibaca dari server, bukan dari penanda di peramban: tanda
    // wajib ganti bisa padam di perangkat lain (lewat Lupa password).
    vendorJson<{ email: string; must_change_password: boolean }>("/api/vendor/me")
      .then((me) => {
        setAccount(me.email);
        setMustChange(me.must_change_password === true);
      })
      .catch((err: Error) => {
        if (err.message === "SESSION_EXPIRED") router.replace("/supplier/login");
        else setMustChange(false);
      });

    fetchAuthOptions()
      .then((o) => o.min_password_length > 0 && setMinLength(o.min_password_length))
      .catch(() => {});
  }, [router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Kecocokan diperiksa saat tombol ditekan, bukan sambil mengetik: peringatan
    // yang menyala sejak huruf pertama selalu benar dan selalu sia-sia.
    if (password !== confirm) {
      setError(t("Konfirmasi password tidak sama."));
      return;
    }

    setBusy(true);
    setError("");
    try {
      await changeOwnPassword(current, password);
    } catch (err) {
      if (err instanceof Error && err.message === "SESSION_EXPIRED") {
        router.replace("/supplier/login");
        return;
      }
      setError(err instanceof Error ? err.message : t("Gagal mengganti password"));
      setBusy(false);
      return;
    }

    // Sesinya diakhiri dan pengguna masuk lagi dengan password barunya. Server
    // juga mengakhiri sesi di perangkat lain, dan cara paling jujur untuk
    // memastikan yang baru benar-benar dipegang pemiliknya adalah memintanya
    // sekali.
    clearVendorSession();
    router.replace(`/supplier/login?email=${encodeURIComponent(account)}&reset=1`);
  };

  const temporary = mustChange === true;
  const currentLabel = temporary ? t("Password Sementara") : t("Password Saat Ini");

  return (
    <AuthShell
      title={t("Ganti Password Anda")}
      subtitle={
        temporary
          ? t("Akun ini dibuatkan oleh tim JNE dengan password sementara yang dikirim lewat email. Buat password Anda sendiri untuk melanjutkan.")
          : t("Setelah password diganti, Anda perlu masuk lagi di semua perangkat.")
      }
      error={error}
      footer={
        // Akun wajib ganti tidak punya tempat untuk kembali: portalnya
        // memang belum dibuka.
        temporary ? undefined : (
          <Link href="/supplier" className="font-bold text-jne-red hover:underline">
            {t("← Kembali ke portal")}
          </Link>
        )
      }
    >
      {account && (
        <p className="mb-3 rounded-lg border border-jne-border bg-jne-bg/60 px-3 py-2 text-xs text-zinc-600">
          {t("Password yang diubah adalah milik akun:")}{" "}
          <span className="font-bold text-jne-navy">{account}</span>
        </p>
      )}

      <form onSubmit={submit} className="flex flex-col gap-3">
        <Labeled label={currentLabel} hint={temporary ? t("Password yang kami kirim ke email Anda.") : undefined}>
          <PasswordInput value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />
        </Labeled>

        <Labeled
          label={t("Password Baru")}
          hint={tf("Minimal {n} karakter, mengandung huruf dan angka, dan harus berbeda dari password saat ini.", {
            n: minLength,
          })}
        >
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" />
        </Labeled>

        <Labeled label={t("Ulangi Password Baru")}>
          <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" />
        </Labeled>

        <SubmitButton busy={busy} disabled={current.length === 0 || password.length === 0 || confirm.length === 0}>
          {t("Simpan Password Baru")}
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
