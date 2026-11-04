"use client";

// Hubungan bisnis vendor — kartu di halaman detail registrasi.
//
// Dua nilainya istilah vendor master ERP, bukan karangan JNE:
//
//   Prospective       datanya sudah benar, tetapi vendor belum boleh
//                     ditransaksikan. Ia bisa diundang ikut sourcing dan
//                     diminta melengkapi kualifikasi.
//   Spend Authorized  vendor boleh menerima PO dan pembayaran.
//
// Kolomnya sudah lama ada dan sudah ikut ke export ERP, tetapi tidak pernah
// ada yang mengisinya dari sini — dalam praktiknya seseorang menyunting
// spreadsheet hasil export sebelum mengunggahnya. Sekarang Procurement
// menetapkannya di tempat keputusannya diambil, dan perubahannya tercatat di
// riwayat: ini keputusan yang membuka atau menutup pintu pembayaran.
//
// Kartunya hanya melapor; penyetelannya di RelationshipDialog — popup yang sama
// yang dipakai sel pada dashboard. Bentuknya mengikuti Masa Berlaku Supplier di
// bawahnya: dua keputusan yang berdampingan, diambil orang yang sama, sebaiknya
// tidak tampil sebagai dua jenis kendali yang berbeda.

import { useState } from "react";
import RelationshipDialog, { RelationshipBadge } from "../../RelationshipDialog";
import { Permission } from "@/lib/types";

export default function RelationshipCard({
  vendorId,
  vendorName,
  value,
  permissions,
  onSaved,
  onSessionExpired,
}: {
  vendorId: number;
  vendorName: string;
  value: string;
  /** Tanggung jawab akun ini; hanya bisa diubah dengan Setup Business Relationship. */
  permissions: Permission[];
  onSaved: () => void;
  onSessionExpired: () => void;
}) {
  const boleh = permissions.includes("setup_relationship");
  const [open, setOpen] = useState(false);

  return (
    <section className="mb-5 rounded-2xl border border-jne-border bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-jne-navy">Hubungan Bisnis</h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            Menentukan apakah vendor ini sudah boleh ditransaksikan. Ikut terkirim ke ERP pada export.
          </p>

          {!boleh && !value && (
            <p className="mt-2 text-xs text-zinc-400">
              Belum ditetapkan. Hanya tim Procurement yang dapat menetapkannya.
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <RelationshipBadge value={value} />
          {boleh && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark"
            >
              {value ? "Ubah" : "Atur"}
            </button>
          )}
        </div>
      </div>

      {open && (
        <RelationshipDialog
          vendorId={vendorId}
          vendorName={vendorName}
          value={value}
          onClose={() => setOpen(false)}
          onSaved={onSaved}
          onSessionExpired={onSessionExpired}
        />
      )}
    </section>
  );
}
