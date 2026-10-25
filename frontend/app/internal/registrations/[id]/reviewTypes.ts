// Tipe yang dipakai bersama oleh halaman detail dan panel verifikasi.
// Diletakkan terpisah dari page.tsx karena berkas page hanya boleh
// mengekspor komponen halaman itu sendiri.

import {
  FieldRef,
  FieldReview,
  RegistrationStatus,
  ReviewSignoff,
  ReviewStatus,
  RoleProgress,
  Scope,
  Vendor,
} from "@/lib/types";

/** Bentuk respons GET /api/vendors/:id/review */
export interface ReviewResponse {
  vendor: Vendor;
  /** Seluruh field registrasi — termasuk yang bukan bagian role ini, sebagai konteks. */
  fields: FieldRef[];
  reviews: FieldReview[];
  signoffs: ReviewSignoff[];
  progress: RoleProgress[];

  roles: string[];
  role_count: number;
  my_role: string;
  my_role_label: string;
  my_scopes: Scope[];
  my_scope_label: string;

  status: RegistrationStatus;
  /**
   * Kunci field yang sedang diajukan perubahannya dan belum diputuskan.
   *
   * Dipakai menandai barisnya sebagai "menunggu keputusan" alih-alih hijau
   * disetujui — status registrasinya memang masih disetujui, dan tanpa
   * penanda ini approver harus mencocokkan sendiri daftar usulan dengan
   * daftar field.
   */
  pending_edit_keys?: string[];

  /** true bila role ini sudah mengunci bagiannya untuk registrasi ini. */
  signed_off: boolean;
  /** Jumlah role yang sudah mengunci. */
  completed: number;
  /**
   * true selama registrasi masih menunggu verifikasi dan akun ini punya bagian.
   * Sudah pernah mengunci tidak membuatnya false — keputusan boleh diperbarui.
   */
  can_review: boolean;
  /** Boleh mengedit data registrasi (tombol Edit di panel verifikasi). */
  can_correct: boolean;
  /**
   * Key field yang menjadi tanggung jawab role ini. Field otomatis (system)
   * tidak masuk daftar ini karena tidak perlu diputuskan.
   */
  my_field_keys: string[];
}

/** Keputusan reviewer terhadap satu field, sebelum dikirim ke backend. */
export interface Decision {
  status: ReviewStatus;
  note: string;
  /**
   * Kolom yang benar-benar bermasalah di dalam baris majemuk.
   *
   * Kosong berarti seluruh baris — perilaku lama, dan tetap benar untuk field
   * bernilai tunggal. Yang dicentang di sini menentukan kolom mana saja yang
   * dibuka untuk supplier; lihat rejectedKeys di backend.
   */
  columns?: string[];
}
