"use client";

// Penjaga halaman yang butuh sesi.
//
// Token hanya ada di penyimpanan peramban, jadi pemeriksaannya harus di client
// setelah mount. Selama belum jelas, halaman merender null — supaya isi halaman
// tidak sempat berkedip untuk pengguna yang ternyata belum masuk.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getAdminToken } from "./adminAuth";
import { staffUrl } from "./staffPath";
import { getVendorToken } from "./vendorAuth";

export type GuardState = "checking" | "allowed";

function useGuard(readToken: () => string | null, loginPath: string): GuardState {
  const router = useRouter();
  const [state, setState] = useState<GuardState>("checking");

  useEffect(() => {
    if (readToken()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState("allowed");
      return;
    }
    router.replace(loginPath);
  }, [router, readToken, loginPath]);

  return state;
}

/** Halaman supplier: alihkan ke /supplier/login bila belum masuk. */
export function useVendorGuard(): GuardState {
  return useGuard(getVendorToken, "/supplier/login");
}

/** Halaman staf JNE: alihkan ke halaman masuk staf bila belum masuk. */
export function useAdminGuard(): GuardState {
  return useGuard(getAdminToken, staffUrl("/login"));
}
