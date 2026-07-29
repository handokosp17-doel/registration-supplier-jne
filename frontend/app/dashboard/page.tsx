"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  FieldRef,
  FieldReview,
  RegistrationStatus,
  ReviewStatus,
  STATUS_CLASS,
  STATUS_LABEL,
  Vendor,
  formatRate,
} from "../../lib/types";

const TOKEN_KEY = "jne_admin_token";

export default function DashboardPage() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Baca token hanya di client (localStorage tidak ada saat SSR)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(localStorage.getItem(TOKEN_KEY));
    setReady(true);
  }, []);

  if (!ready) return null;

  if (!token) {
    return (
      <AdminLogin
        onLogin={(t) => {
          localStorage.setItem(TOKEN_KEY, t);
          setToken(t);
        }}
      />
    );
  }

  return (
    <Dashboard
      token={token}
      onLogout={() => {
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
      }}
    />
  );
}

function AdminLogin({ onLogin }: { onLogin: (token: string) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErr("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Login gagal");
      onLogin(d.token);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Login gagal. Pastikan backend berjalan.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="rounded-2xl border border-jne-border bg-white p-8 shadow-md">
          <div className="mb-6 flex flex-col items-center text-center">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-11 w-auto" />
            <h1 className="mt-4 text-lg font-bold text-jne-navy">Login Admin</h1>
            <p className="text-xs text-zinc-400">Dashboard registrasi vendor khusus admin JNE</p>
          </div>
          {err && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-jne-red">{err}</div>}
          <form onSubmit={submit} className="flex flex-col gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">Username</span>
              <input
                className="w-full rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoFocus
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">Password</span>
              <input
                type="password"
                className="w-full rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </label>
            <button
              type="submit"
              disabled={loading || !username || !password}
              className="mt-2 rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow disabled:opacity-50"
            >
              {loading ? "Masuk…" : "Masuk"}
            </button>
          </form>
        </div>
        <p className="mt-4 text-center text-xs text-zinc-400">
          <Link href="/" className="font-semibold text-jne-navy hover:underline">← Kembali ke Form Registrasi</Link>
        </p>
      </div>
    </div>
  );
}

function Dashboard({ token, onLogout }: { token: string; onLogout: () => void }) {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Vendor | null>(null);
  const [reviewing, setReviewing] = useState<Vendor | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | RegistrationStatus>("all");

  const authHeaders = { Authorization: `Bearer ${token}` };

  const onDelete = async (v: Vendor) => {
    if (!window.confirm(`Hapus registrasi ${v.registration_no} (${v.vendor_name})?\n pajak, kontak, dan dokumen ikut terhapus. Tindakan ini tidak bisa dibatalkan.`))
      return;
    try {
      const res = await fetch(`/api/vendors/${v.id}`, { method: "DELETE", headers: authHeaders });
      if (res.status === 401) return onLogout();
      if (!res.ok) throw new Error();
      if (expanded === v.id) setExpanded(null);
      load();
    } catch {
      setError("Gagal menghapus data. Pastikan backend berjalan.");
    }
  };

  const load = () => {
    setLoading(true);
    fetch("/api/vendors", { headers: authHeaders })
      .then((r) => {
        if (r.status === 401) {
          onLogout();
          throw new Error("Sesi berakhir");
        }
        if (!r.ok) throw new Error("Gagal memuat data");
        return r.json();
      })
      .then((data: Vendor[]) => {
        setVendors(data);
        setError("");
      })
      .catch(() => setError("Gagal memuat data. Pastikan backend berjalan."))
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, []);

  const filtered = vendors.filter((v) => {
    const q = search.toLowerCase();
    const matchSearch =
      v.vendor_name.toLowerCase().includes(q) ||
      v.registration_no.toLowerCase().includes(q) ||
      v.vendor_tax_category.toLowerCase().includes(q);
    const matchStatus = statusFilter === "all" || (v.status ?? "submitted") === statusFilter;
    return matchSearch && matchStatus;
  });

  const countBy = (s: RegistrationStatus) => vendors.filter((v) => (v.status ?? "submitted") === s).length;
  const waitingReview = countBy("submitted");


  return (
    <div className="min-h-screen bg-jne-bg pb-16">
      {/* ===== JNE-style Navbar ===== */}
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
          <div className="flex items-center gap-3">
            {/* JNE Logo */}
            <Image
              src="/jne-logo.svg"
              alt="JNE Express"
              width={120}
              height={44}
              priority
              className="h-11 w-auto"
            />
            <div className="hidden sm:block h-8 w-px bg-jne-border"></div>
            <div className="hidden sm:block">
              <h1 className="text-sm font-bold text-jne-navy">Dashboard</h1>
              <p className="text-[11px] text-zinc-400">Data registrasi vendor yang masuk</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/" className="rounded-lg border border-jne-navy/15 bg-jne-navy/5 px-4 py-2 text-sm font-semibold text-jne-navy transition-all duration-200 hover:bg-jne-navy hover:text-white">
              ← Form Registrasi
            </Link>
            <a
              href={`/api/export?token=${encodeURIComponent(token)}`}
              className="rounded-lg bg-jne-red px-4 py-2 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow"
            >
              ⬇ Export Excel
            </a>
            <button
              onClick={onLogout}
              title="Keluar dari dashboard"
              className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-zinc-500 transition-all duration-200 hover:bg-jne-bg hover:text-jne-navy"
            >
              Logout
            </button>
          </div>
        </div>
        <div className="jne-accent-line"></div>
      </header>

      <main className="mx-auto mt-6 max-w-6xl px-4">
        {/* Ringkasan */}
        <div className="mb-5 grid animate-fade-in grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryCard label="Total Vendor" value={vendors.length} tone="navy" />
          <SummaryCard label="Menunggu Review" value={waitingReview} tone="amber" />
          <SummaryCard label="Perlu Perbaikan" value={countBy("rejected")} tone="red" />
          <SummaryCard label="Disetujui" value={countBy("approved")} tone="emerald" />
        </div>

        {/* Filter status */}
        <div className="mb-4 flex flex-wrap gap-2">
          {([
            ["all", `Semua (${vendors.length})`],
            ["submitted", `Menunggu Review (${waitingReview})`],
            ["rejected", `Perlu Perbaikan (${countBy("rejected")})`],
            ["approved", `Disetujui (${countBy("approved")})`],
            ["draft", `Draft (${countBy("draft")})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setStatusFilter(key)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                statusFilter === key
                  ? "bg-jne-navy text-white shadow-sm"
                  : "border border-jne-border bg-white text-zinc-500 hover:bg-jne-bg"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mb-4 flex items-center justify-between gap-3">
          <input
            className="w-full max-w-sm rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 shadow-sm transition-all focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20 placeholder:text-zinc-400"
            placeholder="Cari vendor / no. registrasi / kategori…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button onClick={load} className="rounded-lg border border-jne-border bg-white px-4 py-2.5 text-sm font-semibold text-jne-navy shadow-sm transition-all duration-200 hover:bg-jne-bg">
            ↻ Refresh
          </button>
        </div>

        {error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-jne-red">{error}</div>}

        <div className="overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-jne-navy text-xs uppercase text-white">
              <tr>
                <th className="px-4 py-3 font-semibold">Reg. No</th>
                <th className="px-4 py-3 font-semibold">Vendor</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Tax Category</th>
                <th className="px-4 py-3 font-semibold">PKP</th>
                <th className="px-4 py-3 text-center font-semibold">Objek Pajak</th>
                <th className="px-4 py-3 font-semibold">Terdaftar</th>
                <th className="px-4 py-3 font-semibold"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-jne-border/50">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-zinc-400">
                    Memuat…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-zinc-400">
                    Belum ada data registrasi.{" "}
                    <Link href="/" className="font-semibold text-jne-red hover:underline">
                      Isi form registrasi →
                    </Link>
                  </td>
                </tr>
              ) : (
                filtered.map((v) => (
                  <VendorRow
                    key={v.id}
                    v={v}
                    token={token}
                    expanded={expanded === v.id}
                    onToggle={() => setExpanded(expanded === v.id ? null : v.id)}
                    onEdit={() => setEditing(v)}
                    onReview={() => setReviewing(v)}
                    onDelete={() => onDelete(v)}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </main>

      {editing && (
        <EditVendorModal
          vendor={editing}
          token={token}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}

      {reviewing && (
        <ReviewModal
          vendorId={reviewing.id}
          token={token}
          onClose={() => setReviewing(null)}
          onDecided={() => {
            setReviewing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function SummaryCard({ label, value, tone }: { label: string; value: number; tone: "navy" | "amber" | "red" | "emerald" }) {
  const cls = {
    navy: "text-jne-navy",
    amber: "text-amber-700",
    red: "text-jne-red",
    emerald: "text-emerald-700",
  }[tone];
  return (
    <div className="rounded-2xl border border-jne-border bg-white p-4 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${cls}`}>{value}</p>
    </div>
  );
}

// ================= Panel Review =================

interface ReviewResponse {
  vendor: Vendor;
  fields: FieldRef[];
  reviews: FieldReview[];
  stages: string[];
  stage: number;
  stage_label: string;
  my_role: string;
  can_review: boolean;
  status: RegistrationStatus;
}

interface Decision {
  status: ReviewStatus;
  note: string;
}

/**
 * Panel verifikasi: tiap field yang diisi vendor punya checkbox Setuju / Tolak sendiri.
 * Field yang ditolak wajib diberi alasan — alasan itulah yang dikirim ke email supplier.
 */
function ReviewModal({
  vendorId,
  token,
  onClose,
  onDecided,
}: {
  vendorId: number;
  token: string;
  onClose: () => void;
  onDecided: () => void;
}) {
  const [data, setData] = useState<ReviewResponse | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");

  const authHeaders = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    fetch(`/api/vendors/${vendorId}/review`, { headers: authHeaders })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "Gagal memuat data review");
        return d as ReviewResponse;
      })
      .then((d) => {
        setData(d);
        // Prefill dengan keputusan yang sudah tersimpan di stage yang sedang berjalan.
        const pre: Record<string, Decision> = {};
        d.reviews.filter((r) => r.stage === d.stage).forEach((r) => {
          pre[r.field_key] = { status: r.status, note: r.note };
        });
        setDecisions(pre);
        setErr("");
      })
      .catch((e: Error) => setErr(e.message))
      .finally(() => setLoading(false));
  }, [vendorId, authHeaders]);

  const groups = useMemo(() => {
    const g: { name: string; fields: FieldRef[] }[] = [];
    (data?.fields ?? []).forEach((f) => {
      const last = g[g.length - 1];
      if (last && last.name === f.group) last.fields.push(f);
      else g.push({ name: f.group, fields: [f] });
    });
    return g;
  }, [data]);

  const total = data?.fields.length ?? 0;
  const decidedCount = Object.keys(decisions).length;
  const rejectedCount = Object.values(decisions).filter((d) => d.status === "rejected").length;
  const missingNote = Object.entries(decisions).some(([, d]) => d.status === "rejected" && !d.note.trim());

  const setDecision = (key: string, patch: Partial<Decision>) =>
    setDecisions((s) => ({ ...s, [key]: { status: patch.status ?? s[key]?.status ?? "approved", note: patch.note ?? s[key]?.note ?? "" } }));

  const toggle = (key: string, status: ReviewStatus) =>
    setDecisions((s) => {
      // Klik ulang pada pilihan yang sama = batalkan keputusan.
      if (s[key]?.status === status) {
        const next = { ...s };
        delete next[key];
        return next;
      }
      return { ...s, [key]: { status, note: s[key]?.note ?? "" } };
    });

  const bulkApprove = () => {
    const next: Record<string, Decision> = { ...decisions };
    (data?.fields ?? []).forEach((f) => {
      if (!next[f.key]) next[f.key] = { status: "approved", note: "" };
    });
    setDecisions(next);
  };

  const send = async (action: "save" | "submit") => {
    if (!data) return;
    setBusy(true);
    setErr("");
    setInfo("");
    try {
      const body = {
        action,
        decisions: Object.entries(decisions).map(([field_key, d]) => ({
          field_key,
          status: d.status,
          note: d.note,
        })),
      };
      const res = await fetch(`/api/vendors/${vendorId}/review`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          d.missing?.length ? `${d.error}: ${d.missing.slice(0, 5).join(", ")}${d.missing.length > 5 ? "…" : ""}` : d.error || "Gagal mengirim keputusan"
        );
      }
      if (action === "save") {
        setInfo("Keputusan sementara tersimpan.");
        return;
      }
      onDecided();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal mengirim keputusan");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-jne-border px-5 py-3">
          <div>
            <h3 className="text-sm font-bold text-jne-navy">Verifikasi Registrasi</h3>
            <p className="text-xs text-zinc-400">
              {data ? `${data.vendor.registration_no} · ${data.vendor.vendor_name}` : "Memuat…"}
            </p>
            {data && data.stages.length > 1 && (
              <p className="mt-1 text-[11px] text-zinc-500">
                Tahap {Math.min(data.stage + 1, data.stages.length)} dari {data.stages.length} · giliran role{" "}
                <span className="font-semibold text-jne-navy">{data.stage_label}</span>
              </p>
            )}
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-lg leading-none text-zinc-400 hover:bg-jne-bg hover:text-jne-navy">✕</button>
        </div>

        <div className="flex-1 overflow-auto p-5">
          {loading ? (
            <p className="py-10 text-center text-sm text-zinc-400">Memuat…</p>
          ) : !data ? (
            <p className="py-10 text-center text-sm text-jne-red">{err || "Data tidak ditemukan"}</p>
          ) : (
            <>
              {err && <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-jne-red">{err}</div>}
              {info && <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">{info}</div>}

              {!data.can_review && (
                <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                  {data.status === "submitted"
                    ? `Giliran verifikasi ada di role "${data.stage_label}", bukan role Anda (${data.my_role}). Panel ini hanya bisa dibaca.`
                    : `Registrasi berstatus "${STATUS_LABEL[data.status]}" — tidak sedang menunggu verifikasi.`}
                </div>
              )}

              {data.can_review && (
                <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-jne-border bg-jne-bg/50 px-4 py-2.5">
                  <p className="mr-auto text-xs text-zinc-600">
                    <span className="font-bold text-jne-navy">{decidedCount}</span> dari {total} field sudah diputuskan
                    {rejectedCount > 0 && <span className="ml-2 font-semibold text-jne-red">· {rejectedCount} ditolak</span>}
                  </p>
                  <button onClick={bulkApprove} className="rounded-lg border border-jne-border bg-white px-3 py-1.5 text-xs font-semibold text-jne-navy hover:bg-jne-bg">
                    ✓ Setujui semua yang belum diputuskan
                  </button>
                  <button onClick={() => setDecisions({})} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-500 hover:text-jne-navy">
                    Reset
                  </button>
                </div>
              )}

              {groups.map((g) => (
                <section key={g.name} className="mb-4 overflow-hidden rounded-xl border border-jne-border">
                  <h4 className="border-b border-jne-border bg-jne-bg/60 px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-jne-navy/70">
                    {g.name}
                  </h4>
                  <ul className="divide-y divide-jne-border/50">
                    {g.fields.map((f) => (
                      <ReviewFieldRow
                        key={f.key}
                        field={f}
                        token={token}
                        decision={decisions[f.key]}
                        readOnly={!data.can_review}
                        onToggle={(status) => toggle(f.key, status)}
                        onNote={(note) => setDecision(f.key, { note })}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </>
          )}
        </div>

        {data?.can_review && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-jne-border bg-white px-5 py-3">
            {missingNote && <p className="mr-auto text-xs font-medium text-jne-red">Field yang ditolak wajib diberi alasan.</p>}
            {!missingNote && decidedCount < total && (
              <p className="mr-auto text-xs text-zinc-500">Sisa {total - decidedCount} field belum diputuskan.</p>
            )}
            <button onClick={onClose} className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-zinc-600 hover:bg-jne-bg">
              Tutup
            </button>
            <button
              onClick={() => send("save")}
              disabled={busy || decidedCount === 0 || missingNote}
              className="rounded-lg border border-jne-navy/20 bg-jne-navy/5 px-4 py-2 text-sm font-semibold text-jne-navy hover:bg-jne-navy/10 disabled:opacity-50"
            >
              Simpan Sementara
            </button>
            <button
              onClick={() => send("submit")}
              disabled={busy || decidedCount < total || missingNote}
              className="rounded-lg bg-jne-red px-5 py-2 text-sm font-bold text-white hover:bg-jne-red-dark disabled:opacity-50"
            >
              {busy ? "Mengirim…" : rejectedCount > 0 ? `Kirim Keputusan (${rejectedCount} ditolak)` : "Setujui & Lanjutkan"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ReviewFieldRow({
  field,
  token,
  decision,
  readOnly,
  onToggle,
  onNote,
}: {
  field: FieldRef;
  token: string;
  decision?: Decision;
  readOnly: boolean;
  onToggle: (status: ReviewStatus) => void;
  onNote: (note: string) => void;
}) {
  const rejected = decision?.status === "rejected";
  return (
    <li className={`px-4 py-3 ${rejected ? "bg-red-50/50" : decision?.status === "approved" ? "bg-emerald-50/40" : ""}`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-zinc-500">{field.label}</p>
          <p className="mt-0.5 break-words text-sm text-jne-navy">{field.value || "-"}</p>
          {field.file_name && (
            <a
              href={`/api/files/${field.file_name}?token=${encodeURIComponent(token)}`}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-block text-xs font-semibold text-jne-red hover:underline"
            >
              Buka dokumen →
            </a>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3 text-xs">
          <label className={`flex cursor-pointer items-center gap-1.5 font-semibold ${readOnly ? "cursor-not-allowed opacity-60" : ""}`}>
            <input
              type="checkbox"
              disabled={readOnly}
              checked={decision?.status === "approved"}
              onChange={() => onToggle("approved")}
              className="h-4 w-4 accent-emerald-600"
            />
            <span className="text-emerald-700">Setuju</span>
          </label>
          <label className={`flex cursor-pointer items-center gap-1.5 font-semibold ${readOnly ? "cursor-not-allowed opacity-60" : ""}`}>
            <input
              type="checkbox"
              disabled={readOnly}
              checked={rejected}
              onChange={() => onToggle("rejected")}
              className="h-4 w-4 accent-red-600"
            />
            <span className="text-jne-red">Tolak</span>
          </label>
        </div>
      </div>

      {rejected && (
        <input
          className="mt-2 w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-xs text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
          placeholder="Alasan penolakan (wajib) — dikirim ke email supplier"
          value={decision?.note ?? ""}
          disabled={readOnly}
          onChange={(e) => onNote(e.target.value)}
        />
      )}
    </li>
  );
}

// Field yang bisa diedit dari dashboard, dikelompokkan.
const EDIT_FIELDS: { group: string; fields: { key: string; label: string }[] }[] = [
  {
    group: "Data Supplier",
    fields: [
      { key: "vendor_name", label: "Nama Vendor" },
      { key: "record_type", label: "Record Type" },
      { key: "address_type", label: "Jenis Alamat" },
      { key: "address", label: "Alamat" },
      { key: "province", label: "Provinsi" },
      { key: "city", label: "Kota/Kabupaten" },
      { key: "postal_code", label: "Kode Pos" },
    ],
  },
  {
    group: "Kontak Utama (kontak #1)",
    fields: [
      { key: "contact_name", label: "Nama Kontak" },
      { key: "contact_type", label: "Tipe Kontak" },
      { key: "phone", label: "Nomor Handphone" },
      { key: "email", label: "Email (supplier)" },
      { key: "fax", label: "Fax" },
    ],
  },
  {
    group: "Pajak",
    fields: [
      { key: "npwp_name", label: "Nama NPWP" },
      { key: "npwp_nitku", label: "NPWP / NITKU" },
      { key: "npwp_address", label: "Alamat NPWP" },
      { key: "pkp_status", label: "Status PKP" },
    ],
  },
  {
    group: "Bank",
    fields: [
      { key: "payment_method", label: "Metode Pembayaran" },
      { key: "bank_group", label: "Bank Grup" },
      { key: "bank_name", label: "Nama Bank (kode)" },
      { key: "bank_account_name", label: "Nama Pemilik Rekening" },
      { key: "bank_account_number", label: "No. Rekening" },
    ],
  },
  {
    group: "Master ERP (diisi manual saat staging)",
    fields: [
      { key: "vendor_code", label: "Vendor Code" },
      { key: "vendor_group", label: "Vendor Group" },
      { key: "business_relationship", label: "Business Relationship" },
      { key: "business_unit", label: "Business Unit" },
      { key: "sales_tax_group", label: "Sales Tax Group" },
      { key: "payment_terms", label: "Payment Terms" },
      { key: "pay_group", label: "Pay Group" },
      { key: "bank_description", label: "Bank Description" },
      { key: "bank_code", label: "Bank Code" },
    ],
  },
];

function EditVendorModal({ vendor, token, onClose, onSaved }: { vendor: Vendor; token: string; onClose: () => void; onSaved: () => void }) {
  const init: Record<string, string> = {};
  EDIT_FIELDS.forEach((g) => g.fields.forEach((f) => (init[f.key] = String((vendor as unknown as Record<string, unknown>)[f.key] ?? ""))));
  const [form, setForm] = useState<Record<string, string>>(init);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const save = async () => {
    setSaving(true);
    setErr("");
    try {
      const res = await fetch(`/api/vendors/${vendor.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Gagal menyimpan");
      }
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-3xl overflow-auto rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-jne-border bg-white px-5 py-3">
          <div>
            <h3 className="text-sm font-bold text-jne-navy">Edit Registrasi</h3>
            <p className="text-xs text-zinc-400">{vendor.registration_no} · {vendor.vendor_name}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-lg leading-none text-zinc-400 hover:bg-jne-bg hover:text-jne-navy">✕</button>
        </div>
        <div className="p-5">
          {err && <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-jne-red">{err}</div>}
          {EDIT_FIELDS.map((g) => (
            <div key={g.group} className="mb-5">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-jne-navy/60">{g.group}</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {g.fields.map((f) => (
                  <label key={f.key} className="block">
                    <span className="mb-1 block text-xs font-semibold text-zinc-500">{f.label}</span>
                    <input
                      className="w-full rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
                      value={form[f.key] ?? ""}
                      onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="sticky bottom-0 flex justify-end gap-2 border-t border-jne-border bg-white px-5 py-3">
          <button onClick={onClose} className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-zinc-600 hover:bg-jne-bg">Batal</button>
          <button onClick={save} disabled={saving} className="rounded-lg bg-jne-red px-5 py-2 text-sm font-bold text-white hover:bg-jne-red-dark disabled:opacity-50">
            {saving ? "Menyimpan…" : "Simpan Perubahan"}
          </button>
        </div>
      </div>
    </div>
  );
}

function VendorRow({
  v,
  token,
  expanded,
  onToggle,
  onEdit,
  onReview,
  onDelete,
}: {
  v: Vendor;
  token: string;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onReview: () => void;
  onDelete: () => void;
}) {
  const status = (v.status ?? "submitted") as RegistrationStatus;
  return (
    <>
      <tr className="cursor-pointer transition-colors hover:bg-jne-bg/70" onClick={onToggle}>
        <td className="px-4 py-3 font-mono text-xs font-semibold text-jne-red">{v.registration_no}</td>
        <td className="px-4 py-3">
          <p className="font-semibold text-jne-navy">{v.vendor_name}</p>
          <p className="text-xs text-zinc-400">{v.npwp_nitku || "NPWP belum diisi"}</p>
        </td>
        <td className="px-4 py-3">
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_CLASS[status]}`}>
            {STATUS_LABEL[status]}
          </span>
        </td>
        <td className="px-4 py-3">
          <span className="rounded-full bg-jne-bg px-2.5 py-1 text-xs font-semibold text-jne-navy">{v.vendor_tax_category}</span>
        </td>
        <td className="px-4 py-3 text-zinc-600">{v.pkp_status}</td>
        <td className="px-4 py-3 text-center">
          <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${v.mappings.length > 1 ? "bg-amber-100 text-amber-800" : "bg-jne-bg text-zinc-600"}`}>
            {v.mappings.length}
          </span>
        </td>
        <td className="px-4 py-3 text-xs text-zinc-500">{v.created_at}</td>
        <td className="px-4 py-3">
          <div className="flex items-center justify-end gap-1">
            <button
              onClick={(e) => { e.stopPropagation(); onReview(); }}
              title="Review data vendor"
              className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                status === "submitted"
                  ? "bg-jne-red text-white hover:bg-jne-red-dark"
                  : "border border-jne-border text-jne-navy hover:bg-jne-bg"
              }`}
            >
              {status === "submitted" ? "Review" : "Lihat Review"}
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onEdit(); }}
              title="Edit registrasi"
              className="rounded-lg p-1.5 text-jne-navy transition hover:bg-jne-navy/10"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onDelete(); }}
              title="Hapus registrasi"
              className="rounded-lg p-1.5 text-jne-red transition hover:bg-jne-red/10"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 7h12M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m1 0v12a1 1 0 01-1 1H8a1 1 0 01-1-1V7h10z" />
              </svg>
            </button>
            <span className="ml-1 text-zinc-400">{expanded ? "▲" : "▼"}</span>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={8} className="bg-jne-bg/50 px-4 py-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
              <div className="rounded-xl border border-jne-border bg-white p-3 text-xs">
                <p className="mb-2 font-bold uppercase text-jne-navy/50 tracking-wide">Kontak ({(v.contacts?.length || (v.contact_name ? 1 : 0))})</p>
                {v.contacts && v.contacts.length > 0 ? (
                  <ul className="flex flex-col gap-1.5">
                    {v.contacts.map((c, i) => (
                      <li key={c.id}>
                        <p className="text-jne-navy">
                          {c.name || "-"}
                          {c.contact_type && <span className="text-zinc-400"> · {c.contact_type}</span>}
                          {i === 0 && <span className="ml-1 rounded bg-jne-navy/10 px-1 py-0.5 text-[9px] font-bold uppercase text-jne-navy">Utama</span>}
                        </p>
                        <p className="text-zinc-500">{c.phone || "-"}{c.phone2 ? ` / ${c.phone2}` : ""}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <>
                    <p className="text-jne-navy">{v.contact_name || "-"}{v.contact_type ? ` · ${v.contact_type}` : ""}</p>
                    <p className="text-zinc-500">{v.phone || "-"}</p>
                  </>
                )}
                <p className="mt-2 border-t border-jne-border/50 pt-1.5 text-zinc-500">Email: {v.email || "-"}{v.fax ? ` · Fax: ${v.fax}` : ""}</p>
                <p className="text-zinc-500">{[v.address, v.city, v.province, v.postal_code].filter(Boolean).join(", ") || "-"}</p>
              </div>
              <div className="rounded-xl border border-jne-border bg-white p-3 text-xs">
                <p className="mb-2 font-bold uppercase text-jne-navy/50 tracking-wide">Pajak</p>
                <p className="text-jne-navy">Nama NPWP: {v.npwp_name || "-"}</p>
                <p className="text-zinc-500">NPWP/NITKU: {v.npwp_nitku || "-"}</p>
                <p className="text-zinc-500">Alamat NPWP: {v.npwp_address || "-"}</p>
              </div>
              <div className="rounded-xl border border-jne-border bg-white p-3 text-xs">
                <p className="mb-2 font-bold uppercase text-jne-navy/50 tracking-wide">Bank</p>
                <p className="text-jne-navy">{v.bank_group || "-"}</p>
                <p className="text-zinc-500">Nama Bank: {v.bank_name || "-"}</p>
                <p className="text-zinc-500">{v.bank_account_name || "-"} · {v.bank_account_number || "-"}</p>
                <p className="text-zinc-500">{v.payment_method}</p>
              </div>
              <div className="rounded-xl border border-jne-border bg-white p-3 text-xs">
                <p className="mb-2 font-bold uppercase text-jne-navy/50 tracking-wide">Dokumen ({(v.documents || []).length})</p>
                {(v.documents || []).length === 0 ? (
                  <p className="text-zinc-400">Belum ada dokumen.</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {v.documents.map((d) => (
                      <li key={d.id}>
                        <a
                          href={`/api/files/${d.stored_name}?token=${encodeURIComponent(token)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-jne-red hover:underline"
                        >
                          {d.doc_type}
                        </a>
                        {d.doc_number && (
                          <span className="ml-1 text-zinc-500">· No. {d.doc_number}</span>
                        )}
                        {d.kode_boq && (
                          <span className="ml-1 rounded bg-jne-red/10 px-1 py-0.5 text-[9px] font-bold uppercase text-jne-red">BOQ {d.kode_boq}</span>
                        )}
                        {d.valid_from && d.valid_to && (
                          <span className="text-zinc-400"> · valid {d.valid_from} → {d.valid_to}</span>
                        )}
                        {d.valid_from && !d.valid_to && (
                          <span className="text-zinc-400"> · terbit {d.valid_from}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="mt-4 overflow-hidden rounded-xl border border-jne-border bg-white">
              <table className="w-full text-left text-xs">
                <thead className="bg-jne-navy text-white">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Tax Category</th>
                    <th className="px-3 py-2 font-semibold">Object Category</th>
                    <th className="px-3 py-2 font-semibold">PPh Object Type</th>
                    <th className="px-3 py-2 font-semibold">Qualification</th>
                    <th className="px-3 py-2 font-semibold">Rate</th>
                    <th className="px-3 py-2 font-semibold">PPh</th>
                    <th className="px-3 py-2 font-semibold">Kode BOQ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-jne-border/50">
                  {v.mappings.map((m) => (
                    <tr key={m.id} className="hover:bg-jne-bg/50">
                      <td className="px-3 py-2 text-zinc-600">{m.tax_category}</td>
                      <td className="px-3 py-2 text-zinc-600">{m.object_category}</td>
                      <td className="px-3 py-2 font-medium text-jne-navy">{m.object_type || "-"}</td>
                      <td className="px-3 py-2 text-zinc-500">{m.qualification || "-"}</td>
                      <td className="px-3 py-2 font-bold text-jne-red">{formatRate(m.rate, m.rate_note)}</td>
                      <td className="px-3 py-2 text-zinc-600">{m.pph_category || "-"}</td>
                      <td className="px-3 py-2 text-zinc-500">{m.kode_boq || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
