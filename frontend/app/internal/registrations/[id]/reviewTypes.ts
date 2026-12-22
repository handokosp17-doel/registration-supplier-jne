// Tipe yang dipakai bersama oleh halaman detail dan panel verifikasi.
// Diletakkan terpisah dari page.tsx karena berkas page hanya boleh
// mengekspor komponen halaman itu sendiri.

import {
  FieldChange,
  FieldRef,
  FieldReview,
  FieldReviewEvent,
  Permission,
  RegistrationStatus,
  RequiredDocSlot,
  ReviewSignoff,
  ReviewStatus,
  RoleProgress,
  Scope,
  Vendor,
} from "@/lib/types";

/** Bentuk respons GET /api/vendors/:id/review */
export interface ReviewResponse {
  vendor: Vendor;
  /** Dokumen wajib menurut isian vendornya — dipakai kartu Dokumen Vendor. */
  required_documents?: RequiredDocSlot[];
  /** Dokumen wajib yang belum diunggah untuk vendor input internal. */
  missing_required_documents?: RequiredDocSlot[];
  /** true bila vendor input internal masih menunggu dokumen wajib dari Procurement. */
  docs_pending_upload?: boolean;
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
  /** Edit dari akun ini menunggu persetujuan superadmin dulu. */
  correction_needs_approval?: boolean;
  /** Field yang punya usulan edit tim internal yang belum diputuskan. */
  pending_correction_keys?: string[];
  /**
   * Data yang sedang dicek ulang karena edit tim internal → pengeditnya.
   * Menolaknya membatalkan edit itu: datanya kembali ke isi sebelum edit.
   */
  staff_edit_keys?: Record<string, string>;
  /** "document.<id>" → kapan supplier menyatakan berkas lamanya sesuai (tanpa unggah ulang). */
  doc_confirmations?: Record<string, string>;
  /**
   * Field atau kolom (address.7.city) → kolom yang ikut dibuka untuk supplier
   * bila ia ditolak, karena isinya bergantung padanya. Lihat
   * backend/internal/vendor/dependents.go.
   */
  field_dependents?: Record<string, { key: string; label: string }[]>;
  /**
   * Seluruh keputusan yang pernah disimpan per field, urut dari yang paling
   * lama. Mengubah Setuju jadi Tolak (atau sebaliknya) tidak menghapus jejaknya.
   */
  decision_history?: Record<string, FieldReviewEvent[]>;
  /** Isi lama kolom yang berubah sejak terakhir diputuskan, per key field. */
  changes_since_decision?: Record<string, FieldChange[]>;
  /** Tim akun ini (procurement/tax/treasury); kosong untuk admin. */
  my_team?: string;
  /** Tanggung jawab akun ini (Pengaturan → Role & Akses). */
  my_permissions?: Permission[];

  /** Sedang langkah 2 permintaan ubah data (verifikasi ulang setelah disetujui). */
  edit_reverify?: boolean;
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
