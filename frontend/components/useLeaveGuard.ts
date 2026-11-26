"use client";

// Menahan pengguna keluar halaman selama ada pekerjaan yang belum selesai
// (UAT 2026-11-26: langkah 2 permintaan ubah data, centang yang belum disimpan).
//
//   - Klik tautan di dalam aplikasi (menu, "← Dashboard"): ditahan dan
//     `pendingHref` terisi — tampilkan dialog sendiri, lalu leave() untuk
//     meneruskan atau stay() untuk membatalkan.
//   - Tutup tab, refresh, atau ketik alamat lain: dialog bawaan browser.
//     Teksnya ditentukan browser dan tidak bisa diubah.
//   - Tombol Kembali browser tidak ditahan: Next.js tidak menyediakan cara
//     yang andal untuk membatalkannya.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function useLeaveGuard(active: boolean) {
  const router = useRouter();
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Browser lama baru memunculkan dialognya bila returnValue diisi.
      e.returnValue = "";
    };

    // Fase capture di document: berjalan SEBELUM penanganan klik <Link> milik
    // React (dipasang di root), jadi navigasinya bisa dibatalkan di sini.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Jangkar di halaman yang sama (navigasi bagian) bukan keluar halaman.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      e.preventDefault();
      e.stopPropagation();
      setPendingHref(url.pathname + url.search + url.hash);
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [active]);

  return {
    pendingHref,
    stay: () => setPendingHref(null),
    leave: () => {
      const href = pendingHref;
      setPendingHref(null);
      if (href) router.push(href);
    },
  };
}
