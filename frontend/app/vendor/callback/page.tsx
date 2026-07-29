"use client";

// Halaman transit untuk alur yang kembali dari luar aplikasi:
// login Google, dan klik tautan verifikasi email.
//
// Backend mengirim token lewat fragment URL (#token=...&email=...) supaya token
// tidak ikut tercatat di access log server maupun header Referer.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { saveVendorSession } from "../../../lib/vendorAuth";

export default function VendorCallbackPage() {
  const router = useRouter();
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

    const token = params.get("token");
    if (!token) {
      setError("Token login tidak diterima. Silakan coba masuk lagi.");
      return;
    }

    saveVendorSession(token, {
      email: params.get("email") ?? "",
      name: params.get("name") ?? "",
    });
    // Bersihkan fragment supaya token tidak tertinggal di history browser.
    window.history.replaceState(null, "", "/vendor/callback");
    // verified=1 datang dari tautan verifikasi email — portal menampilkan
    // sambutan singkat, bukan sekadar masuk diam-diam.
    router.replace(params.get("verified") === "1" ? "/vendor?verified=1" : "/vendor");
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4">
      <div className="w-full max-w-sm rounded-2xl border border-jne-border bg-white p-8 text-center shadow-md">
        <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="mx-auto h-11 w-auto" />
        {error ? (
          <>
            <p className="mt-5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-jne-red">{error}</p>
            <Link
              href="/vendor"
              className="mt-4 inline-block rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white hover:bg-jne-red-dark"
            >
              Kembali ke Halaman Masuk
            </Link>
          </>
        ) : (
          <p className="mt-5 text-sm text-zinc-500">Menyelesaikan proses masuk…</p>
        )}
      </div>
    </div>
  );
}
