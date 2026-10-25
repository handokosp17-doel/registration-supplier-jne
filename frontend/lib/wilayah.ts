// Data wilayah Indonesia untuk dropdown Provinsi, Kota/Kabupaten, Kecamatan,
// dan Kelurahan/Desa.
//
// Dulu di-bundle di sini (provinsi & kota) dan di /public/data (kecamatan &
// kelurahan, CSV). Sekarang isinya tabel dropdown_options di backend, diatur
// superadmin dari layar Pengaturan → Dropdown — kecamatan hasil pemekaran
// tidak lagi menunggu deployment. Seed awalnya tetap dataset yang sama:
// Kepmendagri No. 300.2.2-2430 Tahun 2025 (38 provinsi), dari cahyadsn/wilayah.
//
// Kode memakai format bertitik Kemendagri: "32" provinsi, "32.04" kota/kab,
// "32.04.01" kecamatan, "32.04.01.2001" kelurahan/desa. Yang tersimpan pada
// vendor adalah NAMANYA; kode hanya dipakai untuk memuat tingkat berikutnya.

import { fetchOptions } from "@/lib/options";

export interface Wilayah {
  code: string;
  name: string;
}

export function fetchProvinces(): Promise<Wilayah[]> {
  return fetchOptions("province");
}

// Kota/Kabupaten untuk satu provinsi (kode provinsi, mis. "32").
export function fetchRegencies(provinceCode: string): Promise<Wilayah[]> {
  return fetchOptions("city", provinceCode);
}

// Kecamatan untuk satu kota/kabupaten (kode kab/kota, mis. "32.04").
export function fetchDistricts(regencyCode: string): Promise<Wilayah[]> {
  return fetchOptions("district", regencyCode);
}

// Kelurahan/Desa untuk satu kecamatan (kode kecamatan, mis. "32.04.01").
export function fetchVillages(districtCode: string): Promise<Wilayah[]> {
  return fetchOptions("village", districtCode);
}
