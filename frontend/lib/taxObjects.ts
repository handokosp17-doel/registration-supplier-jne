// Kategori Objek Pajak: penjelasan singkat dan pengelompokan umumnya.
//
// Satu berkas untuk dua pembaca yang berbeda:
//
//   - Supplier, yang perlu tahu "kategori ini untuk apa" saat memilih. Nama
//     resminya panjang dan berbahasa peraturan; tanpa satu kalimat penjelas,
//     memilih objek pajak jadi menebak.
//   - Tim internal, yang perlu membagi tugas review menurut jenis pengadaan.
//     21 kategori terlalu halus untuk itu, jadi ketiganya dirangkum menjadi
//     Barang, Jasa, dan Penghasilan Lain.
//
// Keduanya diletakkan berdampingan dengan sengaja: kalau ada kategori objek
// pajak baru, satu tempat ini yang harus diperbarui — dan lupa mengisinya
// langsung terlihat di `check:rules`, bukan diam-diam jatuh ke kelompok yang
// salah di dashboard.
//
// Kuncinya adalah object_category yang datang dari pph_reference apa adanya.

export type TaxGroup = "Barang" | "Jasa" | "Penghasilan Lain";

export const TAX_GROUPS: TaxGroup[] = ["Barang", "Jasa", "Penghasilan Lain"];

interface TaxObjectInfo {
  group: TaxGroup;
  /** Satu kalimat: kategori ini dipakai untuk apa. */
  hint: string;
}

const INFO: Record<string, TaxObjectInfo> = {
  // ---------- Barang ----------
  "Pembelian Barang / Material": {
    group: "Barang",
    hint: "Pembelian barang atau material tanpa jasa pengerjaan — mis. alat tulis, suku cadang, kemasan. Pembelian barang murni tidak dipotong PPh.",
  },

  // ---------- Jasa ----------
  "Jasa": {
    group: "Jasa",
    hint: "Jasa yang dikerjakan badan usaha untuk JNE — mis. kebersihan, keamanan, perbaikan, konsultan, teknologi informasi.",
  },
  "Jasa Keuangan yang Berfungsi Sebagai Penyalur Pinjaman dan/atau Pembiayaan yang Diatur dengan Peraturan Menteri Keuangan": {
    group: "Jasa",
    hint: "Lembaga pembiayaan resmi yang menyalurkan pinjaman, sesuai daftar dalam Peraturan Menteri Keuangan.",
  },
  "Kontruksi atas Jasa dan Material (Badan Usaha & Perorangan)": {
    group: "Jasa",
    hint: "Pekerjaan bangunan beserta materialnya — mis. renovasi gudang, pembangunan kantor. Tarifnya bergantung ada tidaknya sertifikat badan usaha; bila ada, salinannya wajib dilampirkan.",
  },
  "Royalti, Software License kepada Pemilik Lisensi": {
    group: "Jasa",
    hint: "Pembayaran atas hak pakai — lisensi perangkat lunak, langganan sistem, merek, atau hak cipta.",
  },
  "Honorarium, Komisi, atau Pembayaran Lain Sebagai Imbalan Sehubungan dengan Jasa Orang Pribadi Bukan Pegawai": {
    group: "Jasa",
    hint: "Jasa yang dikerjakan perorangan yang bukan pegawai JNE — mis. kurir mitra, teknisi lepas, narasumber, tenaga ahli.",
  },
  "Imbalan Peserta Kegiatan selain Pegawai Tetap": {
    group: "Jasa",
    hint: "Imbalan bagi peserta kegiatan — mis. pelatihan, rapat, lomba, atau seminar yang diselenggarakan JNE.",
  },
  "Perusahaan Charter Penerbangan Dalam Negeri": {
    group: "Jasa",
    hint: "Sewa pesawat charter dalam negeri untuk pengangkutan kiriman.",
  },
  "Perusahaan Pelayaran Dalam Negeri": {
    group: "Jasa",
    hint: "Pengangkutan lewat laut oleh perusahaan pelayaran Indonesia.",
  },
  "Perusahaan Pelayaran Asing atau Penerbangan Luar Negeri": {
    group: "Jasa",
    hint: "Pengangkutan oleh maskapai atau pelayaran asing.",
  },
  "Agen Angkutan Laut": {
    group: "Jasa",
    hint: "Agen yang mengurus pengiriman darat yang diteruskan lewat laut.",
  },
  "Tarif SMU Supplier": {
    group: "Jasa",
    hint: "Biaya kiriman udara yang dibayarkan ke supplier — SMU, handling, warehouse, dan biaya bandara lainnya.",
  },
  "Tarif SMU Airlines": {
    group: "Jasa",
    hint: "Biaya kiriman udara yang dibayarkan ke maskapai — SMU, handling, warehouse, biaya bandara, beserta admin fee-nya.",
  },

  // ---------- Penghasilan Lain ----------
  "Sewa": {
    group: "Penghasilan Lain",
    hint: "Sewa harta: tanah dan bangunan, kendaraan bermotor, atau peralatan. Tarifnya berbeda-beda menurut jenis hartanya.",
  },
  "Bunga": {
    group: "Penghasilan Lain",
    hint: "Bunga pinjaman, obligasi, atau imbalan sejenis yang dibayarkan JNE.",
  },
  "Dividen selain Pengecualian Pasal 4 (3) huruf f dan/atau Pasal 17 ayat (2c) UU PPh": {
    group: "Penghasilan Lain",
    hint: "Pembagian laba kepada pemegang saham, di luar dividen yang dikecualikan undang-undang.",
  },
  "Penghasilan yang Dibayar atau Terutang kepada Bank": {
    group: "Penghasilan Lain",
    hint: "Pembayaran kepada bank sebagai penerima penghasilan — tidak dipotong PPh.",
  },
  "Hadiah, Penghargaan, Bonus, dan Sejenisnya": {
    group: "Penghasilan Lain",
    hint: "Hadiah atau penghargaan atas prestasi dan kinerja — mis. bonus mitra, apresiasi vendor terbaik.",
  },
  "Hadiah Undian (Badan Usaha & Perorangan)": {
    group: "Penghasilan Lain",
    hint: "Hadiah yang pemenangnya ditentukan undian, bukan prestasi.",
  },
  "Payroll & Imbalan Lain bagi Pegawai Tetap (PKWT & PKWTT)": {
    group: "Penghasilan Lain",
    hint: "Gaji dan tunjangan pegawai tetap. Dihitung manual per bulan, bukan per transaksi.",
  },
  "Payroll & Imbalan Lain bagi Pegawai Tidak Tetap (Freelances & Crowdsourcing)": {
    group: "Penghasilan Lain",
    hint: "Upah pegawai tidak tetap, pekerja lepas, dan mitra crowdsourcing. Dihitung manual per bulan.",
  },
  "Mantan Pegawai": {
    group: "Penghasilan Lain",
    hint: "Pembayaran kepada mantan pegawai — mis. jasa produksi, tantiem, atau bonus setelah berhenti bekerja.",
  },
};

/** Penjelasan singkat sebuah kategori objek pajak; kosong bila belum ada. */
export function taxObjectHint(objectCategory: string): string {
  return INFO[objectCategory]?.hint ?? "";
}

/**
 * Kelompok umum sebuah kategori objek pajak.
 *
 * Kategori yang belum terdaftar jatuh ke "Penghasilan Lain" — bukan karena itu
 * tebakan yang baik, melainkan karena dashboard tidak boleh menyembunyikan
 * registrasi hanya karena ada kategori baru yang belum dipetakan. `check:rules`
 * yang bertugas menemukannya.
 */
export function taxObjectGroup(objectCategory: string): TaxGroup {
  return INFO[objectCategory]?.group ?? "Penghasilan Lain";
}

/**
 * Apakah objek pajak berkategori ini punya Kode Bukti Potong Pajak / Kode
 * Pajak BOQ.
 *
 * Kodenya diketik supplier — kode bukti potong yang ia pakai. Pembelian
 * barang/material murni tidak dipotong PPh, jadi tidak ada bukti potong dan
 * kolomnya dibiarkan kosong. Contoh kode dari Masterfile PPh (kode_boq objek
 * pajak) hanya ditampilkan sebagai contoh, tidak diisikan. Cerminan
 * vendor.KodeBoqApplies di server — keduanya harus sama.
 */
export function kodeBoqApplies(objectCategory: string): boolean {
  return !objectCategory.trim().toLowerCase().startsWith("pembelian barang");
}

/** Seluruh kategori yang sudah punya keterangan — dipakai pemeriksa. */
export function knownTaxObjects(): string[] {
  return Object.keys(INFO);
}
