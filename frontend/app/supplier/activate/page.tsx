"use client";

// /supplier/activate — masukkan kode aktivasi 6 digit dari email.
//
// Aktivasi tidak menerbitkan sesi: setelah akun aktif, pengguna diarahkan ke
// halaman masuk. Jadi tidak ada jalan masuk yang melewati form login.

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import AuthShell, { Labeled, SubmitButton, authInputCls } from "../AuthShell";
import { AuthError, AuthOptions, fetchAuthOptions, resendVerification, verifyAccountCode } from "@/lib/vendorAuth";
import { useI18n } from "@/lib/i18n";

const CODE_LENGTH = 6;

/**
 * Jeda bawaan sebelum kode boleh diminta lagi, dalam detik.
 *
 * Hanya tebakan awal untuk saat halaman baru dibuka sesudah kode terkirim —
 * setiap jawaban server membawa angkanya sendiri dan menimpa yang ini. Klien
 * tidak boleh menjadi sumber kebenaran soal ini: tombol yang menyala lebih
 * cepat daripada servernya hanya menghasilkan penolakan.
 */
const RESEND_COOLDOWN_SECONDS = 120;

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
  const [notice, setNotice] = useState(initialNotice(params.get("pending")));
  /**
   * Sisa jeda kirim ulang, dalam detik. 0 = tombolnya boleh ditekan.
   *
   * Dimulai terisi bila halaman ini dibuka tepat setelah kode dikirim
   * (?sent=1) — saat itu jedanya memang sudah berjalan di server, dan tombol
   * yang terlihat aktif hanya akan ditolak.
   */
  const [cooldown, setCooldown] = useState(params.get("sent") === "1" ? RESEND_COOLDOWN_SECONDS : 0);
  /**
   * Umur kode & jeda kirim ulang, dibaca dari server.
   *
   * Keduanya bisa diubah lewat environment, dan kalimat di layar harus
   * mengikutinya — angka yang diketik tetap di sini akan berbohong pada hari
   * pertama setelan itu diganti.
   */
  const [options, setOptions] = useState<AuthOptions | null>(null);

  useEffect(() => {
    fetchAuthOptions()
      .then((o) => {
        setOptions(o);
        // Halaman yang dibuka tepat setelah kode terkirim memulai hitungan
        // dengan tebakan; begitu angka servernya tiba, hitungannya disetel
        // ulang ke angka itu.
        if (params.get("sent") === "1" && o.resend_cooldown_seconds > 0) {
          setCooldown(o.resend_cooldown_seconds);
        }
      })
      .catch(() => setOptions(null));
    // params sengaja tidak jadi dependensi: yang dibaca hanya keadaan saat
    // halaman dibuka, dan menambahkannya membuat efek ini berjalan ulang setiap
    // kali querystring berubah — termasuk menyalakan lagi jeda yang sudah habis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Satu penghitung untuk seluruh halaman, berhenti sendiri saat mencapai nol.
  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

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
            {t("Kirim kode baru")}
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
      setCooldown(result.retry_after ?? RESEND_COOLDOWN_SECONDS);
      setCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Gagal mengirim ulang kode"));
      // Server menolak karena jedanya belum habis: pakai angkanya, bukan angka
      // kita sendiri. Hitungan klien bisa meleset karena tab yang tertidur,
      // jam yang berbeda, atau halaman yang dimuat ulang.
      if (err instanceof AuthError && err.retryAfter) setCooldown(err.retryAfter);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title={t("Aktivasi Akun")}
      subtitle={
        tf("Masukkan {n} angka yang kami kirim ke {email}. Cek juga folder spam.", {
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
          hint={tf("Kode berlaku {n} menit. Setelah 5 kali salah, kode tidak bisa dipakai lagi dan Anda perlu meminta kode baru.", { n: options?.verification_ttl_minutes ?? 10 })}
        >
          <CodeInput value={code} onChange={setCode} />
        </Labeled>

        <SubmitButton busy={busy} disabled={code.length < CODE_LENGTH || !email}>
          {t("Aktifkan Akun")}
        </SubmitButton>
      </form>

      {/* Kirim ulang boleh berkali-kali; yang dibatasi hanya jedanya. Sisa
          waktunya disebutkan, bukan disembunyikan di balik tombol mati tanpa
          keterangan — orang yang tidak tahu harus menunggu berapa lama akan
          terus menekannya. */}
      <button
        onClick={resend}
        disabled={busy || !email || cooldown > 0}
        className="mt-3 w-full text-center text-xs font-semibold text-zinc-500 hover:text-jne-navy disabled:opacity-50"
      >
        {cooldown > 0
          ? tf("Kirim ulang kode dalam {n} detik", { n: cooldown })
          : t("Tidak menerima kode? Kirim ulang")}
      </button>
    </AuthShell>
  );
}

/**
 * Enam kotak angka, satu state.
 *
 * Satu kolom per angka, bukan satu kotak panjang: kodenya disalin dari email,
 * dan enam kotak membuat jumlah angkanya terlihat sebelum diketik. Tempel tetap
 * bekerja — enam angka yang di-paste mengisi semua kotak sekaligus, karena yang
 * dibaca adalah seluruh isi yang masuk, bukan satu karakter terakhir.
 *
 * Nilainya tetap SATU string di state. Enam state terpisah akan membuat
 * "kodenya sudah lengkap atau belum" jadi perhitungan, padahal itu pertanyaan
 * yang ditanyakan tombol kirim di setiap render.
 */
function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = value.padEnd(CODE_LENGTH, " ").slice(0, CODE_LENGTH).split("");

  const write = (i: number, raw: string) => {
    const typed = raw.replace(/\D/g, "");
    if (!typed) return;
    const next = (value.slice(0, i) + typed + value.slice(i + typed.length))
      .replace(/\D/g, "")
      .slice(0, CODE_LENGTH);
    onChange(next);
    refs.current[Math.min(i + typed.length, CODE_LENGTH - 1)]?.focus();
  };

  // Backspace di kotak kosong memundurkan kursor, bukan diam. Tanpa ini,
  // menghapus satu angka yang salah butuh klik ke kotaknya lebih dulu.
  const back = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Backspace") return;
    e.preventDefault();
    const at = value[i] ? i : Math.max(i - 1, 0);
    onChange((value.slice(0, at) + value.slice(at + 1)).slice(0, CODE_LENGTH));
    refs.current[at]?.focus();
  };

  return (
    <div className="grid grid-cols-6 gap-2">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={d.trim()}
          onChange={(e) => write(i, e.target.value)}
          onKeyDown={(e) => back(i, e)}
          onFocus={(e) => e.target.select()}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={`${i + 1}`}
          autoFocus={i === 0}
          className="w-full rounded-lg border border-jne-border bg-white py-3 text-center text-xl font-bold tabular-nums text-jne-navy focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
        />
      ))}
    </div>
  );
}

// Tepat setelah daftar (?sent=1) tidak ada kotak hijau: judul kecilnya sudah
// menyebut kode dikirim ke alamat mana, dan kotak yang mengulang kalimat yang
// sama hanya menambah bacaan.
function initialNotice(pending: string | null): string {
  if (pending === "1") return "Akun Anda belum aktif. Masukkan kode aktivasi dari email untuk melanjutkan.";
  return "";
}
