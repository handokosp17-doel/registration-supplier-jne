"use client";

// /<staff>/activate?token=… — dibuka dari tautan di email akun staf baru.
//
// Tidak ada tombol "Aktifkan": tautannya sendiri sudah berarti "ya, ini saya",
// jadi permintaannya dikirim begitu halaman terbuka. Sesudah berhasil, pemilik
// akun diarahkan ke halaman masuk dengan username terisi — password default
// ada di email yang sama, dan sesudah masuk ia langsung diminta menggantinya.

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiFetch } from "@/lib/apiBase";
import { staffUrl } from "@/lib/staffPath";
import StaffAuthCard, { staffButtonCls } from "../StaffAuthCard";

export default function StaffActivatePage() {
  return (
    <Suspense fallback={null}>
      <Activate />
    </Suspense>
  );
}

function Activate() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [error, setError] = useState("");
  // Strict Mode menjalankan efek dua kali di development. Token sekali pakai,
  // jadi panggilan kedua pasti ditolak dan menimpa hasil yang sebenarnya berhasil.
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;

    if (!token) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError("Tautan aktivasi tidak lengkap. Buka tautan langsung dari email Anda.");
      return;
    }

    apiFetch("/api/auth/staff/activate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Aktivasi gagal.");
        router.replace(staffUrl(`/login?activated=1&username=${encodeURIComponent(data.username ?? "")}`));
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Aktivasi gagal. Coba lagi."));
  }, [token, router]);

  return (
    <StaffAuthCard
      title="Aktivasi Akun Staf"
      subtitle={error ? "Akun Anda belum bisa diaktifkan." : "Sedang mengaktifkan akun Anda…"}
      error={error}
    >
      {error && (
        <Link href={staffUrl("/login")} className={`block ${staffButtonCls}`}>
          Ke halaman masuk
        </Link>
      )}
    </StaffAuthCard>
  );
}
