"use client";

// Penjaga halaman yang butuh sesi.
//
// Penanda sesi hanya ada di penyimpanan peramban (tokennya sendiri di cookie
// HttpOnly), jadi pemeriksaannya harus di client setelah mount. Selama belum jelas, halaman merender null — supaya isi halaman
// tidak sempat berkedip untuk pengguna yang ternyata belum masuk.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { hasAdminSession } from "./adminAuth";
import { staffUrl } from "./staffPath";
import { hasVendorSession } from "./vendorAuth";

export type GuardState = "checking" | "allowed";

function useGuard(hasSession: () => boolean, loginPath: string): GuardState {
  const router = useRouter();
  const [state, setState] = useState<GuardState>("checking");

  useEffect(() => {
    if (hasSession()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState("allowed");
      return;
    }
    router.replace(loginPath);
  }, [router, hasSession, loginPath]);

  return state;
}

/** Halaman supplier: alihkan ke /supplier/login bila belum masuk. */
export function useVendorGuard(): GuardState {
  return useGuard(hasVendorSession, "/supplier/login");
}

/** Halaman staf JNE: alihkan ke halaman masuk staf bila belum masuk. */
export function useAdminGuard(): GuardState {
  return useGuard(hasAdminSession, staffUrl("/login"));
}
