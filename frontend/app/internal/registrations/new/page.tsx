"use client";

// Input supplier oleh tim internal — satu vendor, diisi manual.
//
// Saudara kembar dari impor massal: keduanya memasukkan vendor yang tidak
// mendaftar sendiri, keduanya menghasilkan baris bertanda input internal, dan
// keduanya hanya boleh dipakai Procurement. Bedanya cuma jumlah — impor untuk
// ratusan baris dari Excel, halaman ini untuk satu vendor yang datanya ada di
// meja tetapi tidak ada di berkas mana pun.
//
// Formulirnya BUKAN salinan formulir supplier, melainkan formulir supplier itu
// sendiri, dipanggil dengan mode berbeda. Menyalinnya berarti dua tempat yang
// harus diingat setiap kali ada field baru, aturan validasi baru, atau jenis
// dokumen baru — dan yang kedua selalu yang terlupakan.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StaffIdentity, can } from "@/lib/types";
import { adminJson, clearAdminSession } from "@/lib/adminAuth";
import { useAdminGuard } from "@/lib/useAuthGuard";
import { staffUrl } from "@/lib/staffPath";
import { RegistrationForm } from "@/app/supplier/registrations/new/page";

export default function InternalNewRegistrationPage() {
  const guard = useAdminGuard();
  if (guard === "checking") return null;
  return <Gate />;
}

function Gate() {
  const router = useRouter();
  const [me, setMe] = useState<StaffIdentity | null>(null);
  const [checked, setChecked] = useState(false);

  const onExpired = useCallback(() => {
    void clearAdminSession().finally(() => router.replace(staffUrl("/login?expired=1")));
  }, [router]);

  useEffect(() => {
    adminJson<StaffIdentity>("/api/auth/me")
      .then(setMe)
      .catch(() => onExpired())
      .finally(() => setChecked(true));
  }, [onExpired]);

  if (!checked) return null;

  // Penjaga sesungguhnya tetap di backend. Yang di sini hanya menghindari
  // menampilkan formulir enam langkah yang kirimannya pasti ditolak.
  const boleh = can(me, "internal_create");
  if (!boleh) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4">
        <div className="rounded-2xl border border-jne-border bg-white p-8 text-center shadow-sm">
          <p className="text-sm text-zinc-500">
            Input supplier hanya untuk role dengan tanggung jawab Internal Creation.
          </p>
          <Link href={staffUrl()} className="mt-4 inline-block text-sm font-semibold text-jne-red hover:underline">
            ← Kembali ke Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return <RegistrationForm mode="internal" account={me?.username ?? ""} />;
}
