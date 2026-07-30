"use client";

// Kartu masuk / daftar untuk supplier.
//
// Tiga mode dalam satu komponen karena ketiganya berbagi bentuk yang sama
// dan pengguna sering berpindah di antaranya:
//   masuk  — email + password
//   daftar — nama, email, password
//   lupa   — minta tautan reset password

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AuthError,
  AuthOptions,
  NextAction,
  fetchAuthOptions,
  loginWithPassword,
  registerWithPassword,
  requestPasswordReset,
  resendVerification,
} from "../../lib/vendorAuth";

type Mode = "login" | "register" | "forgot";

const MODE_TITLE: Record<Mode, string> = {
  login: "Portal Supplier",
  register: "Daftar Akun Supplier",
  forgot: "Lupa Password",
};

const MODE_SUBTITLE: Record<Mode, string> = {
  login: "Masuk untuk mendaftar sebagai supplier JNE dan memantau status registrasi Anda.",
  register: "Buat akun untuk mulai mengisi formulir registrasi supplier.",
  forgot: "Masukkan email Anda. Kami akan mengirim tautan untuk membuat password baru.",
};

export default function AuthCard({ onSignedIn }: { onSignedIn: () => void }) {
  const [options, setOptions] = useState<AuthOptions | null>(null);
  const [mode, setMode] = useState<Mode>("login");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Terisi setelah pendaftaran berhasil, supaya tombol "kirim ulang" tahu alamatnya.
  const [awaitingVerification, setAwaitingVerification] = useState("");
  // Saran langkah berikutnya saat email sudah terdaftar.
  const [suggestion, setSuggestion] = useState<NextAction | null>(null);

  useEffect(() => {
    fetchAuthOptions()
      .then(setOptions)
      .catch(() => setOptions({
        google: false,
        password: true,
        verification_required: true,
        min_password_length: 8,
        allowed_email_domains: null,
      }));
  }, []);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError("");
    setNotice("");
    setAwaitingVerification("");
    setSuggestion(null);
    setPassword("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    setSuggestion(null);

    try {
      if (mode === "login") {
        await loginWithPassword(email, password);
        onSignedIn();
        return;
      }

      if (mode === "register") {
        const result = await registerWithPassword(name, email, password);
        if (!result.verification_required) {
          onSignedIn();
          return;
        }
        setAwaitingVerification(email);
        setNotice(result.message);
        return;
      }

      const result = await requestPasswordReset(email);
      setNotice(result.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan. Silakan coba lagi.");
      // Email sudah dipakai: tampilkan tombol langkah berikutnya, bukan sekadar pesan.
      if (err instanceof AuthError && err.action) {
        setSuggestion(err.action);
        if (err.action === "verify" && err.email) setAwaitingVerification(err.email);
      }
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await resendVerification(awaitingVerification);
      setNotice(result.message);
      setSuggestion(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengirim ulang email");
    } finally {
      setBusy(false);
    }
  };

  const minLength = options?.min_password_length ?? 8;
  const domains = options?.allowed_email_domains ?? [];

  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4 py-10">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="rounded-2xl border border-jne-border bg-white p-8 shadow-md">
          <div className="mb-6 flex flex-col items-center text-center">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-11 w-auto" />
            <h1 className="mt-4 text-lg font-bold text-jne-navy">{MODE_TITLE[mode]}</h1>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">{MODE_SUBTITLE[mode]}</p>
          </div>

          {notice && (
            <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs leading-relaxed font-medium text-emerald-800">
              {notice}
              {awaitingVerification && (
                <button
                  onClick={resend}
                  disabled={busy}
                  className="mt-2 block font-bold text-emerald-900 underline disabled:opacity-50"
                >
                  Tidak menerima email? Kirim ulang
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-relaxed font-medium text-jne-red">
              {error}

              {suggestion === "login" && (
                <button
                  onClick={() => {
                    switchMode("login");
                    setError("");
                  }}
                  className="mt-2 block font-bold text-jne-red underline"
                >
                  Masuk dengan email ini
                </button>
              )}

              {suggestion === "verify" && (
                <button
                  onClick={resend}
                  disabled={busy}
                  className="mt-2 block font-bold text-jne-red underline disabled:opacity-50"
                >
                  Kirim ulang tautan aktivasi
                </button>
              )}

              {suggestion === "google" && options?.google && (
                <a href="/api/auth/google/start" className="mt-2 block font-bold text-jne-red underline">
                  Masuk dengan Google
                </a>
              )}
            </div>
          )}

          <form onSubmit={submit} className="flex flex-col gap-3">
            {mode === "register" && (
              <Labeled label="Nama / Nama Perusahaan">
                <input
                  className={inputCls}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="PT Contoh Sejahtera"
                  autoComplete="organization"
                />
              </Labeled>
            )}

            <Labeled label="Email">
              <input
                type="email"
                required
                className={inputCls}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@perusahaan.co.id"
                autoComplete="email"
                autoFocus
              />
              {mode === "register" && domains.length > 0 && (
                <p className="mt-1 text-[11px] text-zinc-400">
                  Domain yang diizinkan: {domains.join(", ")}
                </p>
              )}
            </Labeled>

            {mode !== "forgot" && (
              <Labeled label="Password">
                <input
                  type="password"
                  required
                  className={inputCls}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                />
                {mode === "register" && (
                  <p className="mt-1 text-[11px] text-zinc-400">
                    Minimal {minLength} karakter, mengandung huruf dan angka.
                  </p>
                )}
              </Labeled>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mt-2 rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow disabled:opacity-50"
            >
              {busy ? "Memproses…" : mode === "login" ? "Masuk" : mode === "register" ? "Daftar" : "Kirim Tautan Reset"}
            </button>
          </form>

          {mode === "login" && (
            <button
              onClick={() => switchMode("forgot")}
              className="mt-3 w-full text-center text-xs font-semibold text-zinc-400 hover:text-jne-navy"
            >
              Lupa password?
            </button>
          )}

          {options?.google && mode !== "forgot" && (
            <>
              <div className="my-5 flex items-center gap-3">
                <span className="h-px flex-1 bg-jne-border" />
                <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">atau</span>
                <span className="h-px flex-1 bg-jne-border" />
              </div>
              <a
                href="/api/auth/google/start"
                className="flex w-full items-center justify-center gap-3 rounded-lg border border-jne-border bg-white px-5 py-3 text-sm font-semibold text-zinc-700 shadow-sm transition-all duration-200 hover:bg-jne-bg hover:shadow"
              >
                <GoogleIcon />
                Masuk dengan Google
              </a>
            </>
          )}

          <div className="mt-6 border-t border-jne-border/60 pt-4 text-center text-xs text-zinc-500">
            {mode === "login" ? (
              <>
                Belum punya akun?{" "}
                <button onClick={() => switchMode("register")} className="font-bold text-jne-red hover:underline">
                  Daftar sekarang
                </button>
              </>
            ) : (
              <>
                Sudah punya akun?{" "}
                <button onClick={() => switchMode("login")} className="font-bold text-jne-red hover:underline">
                  Masuk di sini
                </button>
              </>
            )}
          </div>
        </div>

        <p className="mt-4 text-center text-xs text-zinc-400">
          Staf JNE?{" "}
          <Link href="/dashboard" className="font-semibold text-jne-navy hover:underline">
            Masuk ke dashboard admin →
          </Link>
        </p>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-zinc-500">{label}</span>
      {children}
    </label>
  );
}

function GoogleIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
