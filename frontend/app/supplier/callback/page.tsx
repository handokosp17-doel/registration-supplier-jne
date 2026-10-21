"use client";

// Halaman transit setelah login Google.
//
// Backend sudah memasang cookie sesi HttpOnly pada respons callback Google, lalu
// mengirim profil singkat lewat fragment URL (#session=1&email=...). Token
// sendiri tidak pernah lewat URL.
//
// Aktivasi akun email+password tidak lewat sini: kodenya diketik di halaman
// masuk, dan setelah aktif pengguna login sendiri.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { saveVendorSession } from "@/lib/vendorAuth";
import { useI18n } from "@/lib/i18n";

export default function VendorCallbackPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [error, setError] = useState("");

  useEffect(() => {
    const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : window.location.hash;
    const params = new URLSearchParams(hash);

    const err = params.get("error");
    if (err) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError(err);
      return;
    }

    if (params.get("session") !== "1") {
      // Disimpan mentah, diterjemahkan saat render: efek ini hanya boleh
      // berjalan sekali — fragment OAuth-nya dibersihkan setelah dibaca — jadi
      // penerjemah tidak boleh menjadi dependensinya.
      setError("Token login tidak diterima. Silakan coba masuk lagi.");
      return;
    }

    saveVendorSession({
      email: params.get("email") ?? "",
      name: params.get("name") ?? "",
    });
    // Bersihkan fragment supaya profil tidak tertinggal di history browser.
    window.history.replaceState(null, "", "/supplier/callback");
    router.replace("/supplier");
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4">
      <div className="w-full max-w-sm rounded-2xl border border-jne-border bg-white p-6 text-center shadow-md sm:p-8">
        <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="mx-auto h-11 w-auto" />
        {error ? (
          <>
            <p className="mt-5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-jne-red">{t(error)}</p>
            <Link
              href="/supplier"
              className="mt-4 inline-block rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white hover:bg-jne-red-dark"
            >
              {t("Kembali ke Halaman Masuk")}
            </Link>
          </>
        ) : (
          <p className="mt-5 text-sm text-zinc-500">{t("Menyelesaikan proses masuk…")}</p>
        )}
      </div>
    </div>
  );
}
