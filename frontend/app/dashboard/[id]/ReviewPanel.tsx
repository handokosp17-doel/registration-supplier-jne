"use client";

// Panel verifikasi: setiap field yang diisi supplier punya checkbox
// Setuju / Tolak sendiri. Field yang ditolak wajib diberi alasan — alasan itulah
// yang dikirim ke email supplier dan ditampilkan di halaman perbaikannya.

import { useEffect, useMemo, useState } from "react";
import { FieldRef, ReviewStatus, STATUS_LABEL } from "../../../lib/types";
import { adminFetch, getAdminToken, isSessionExpired } from "../../../lib/adminAuth";
import { Decision, ReviewResponse } from "./reviewTypes";

export default function ReviewPanel({ data, onDecided }: { data: ReviewResponse; onDecided: () => void }) {
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [token, setToken] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(getAdminToken() ?? "");
  }, []);

  // Isi awal dari keputusan yang sudah tersimpan di stage yang sedang berjalan.
  useEffect(() => {
    const saved: Record<string, Decision> = {};
    data.reviews
      .filter((r) => r.stage === data.stage)
      .forEach((r) => {
        saved[r.field_key] = { status: r.status, note: r.note };
      });
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDecisions(saved);
  }, [data]);

  const groups = useMemo(() => groupFields(data.fields), [data.fields]);

  const total = data.fields.length;
  const decidedCount = Object.keys(decisions).length;
  const rejectedCount = Object.values(decisions).filter((d) => d.status === "rejected").length;
  const missingNote = Object.values(decisions).some((d) => d.status === "rejected" && !d.note.trim());

  const toggle = (key: string, status: ReviewStatus) =>
    setDecisions((prev) => {
      // Klik ulang pada pilihan yang sama membatalkan keputusan.
      if (prev[key]?.status === status) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: { status, note: prev[key]?.note ?? "" } };
    });

  const setNote = (key: string, note: string) =>
    setDecisions((prev) => ({ ...prev, [key]: { status: prev[key]?.status ?? "rejected", note } }));

  const approveRemaining = () =>
    setDecisions((prev) => {
      const next = { ...prev };
      data.fields.forEach((f) => {
        if (!next[f.key]) next[f.key] = { status: "approved", note: "" };
      });
      return next;
    });

  const send = async (action: "save" | "submit") => {
    setBusy(true);
    setErr("");
    setInfo("");
    try {
      const res = await adminFetch(`/api/vendors/${data.vendor.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          decisions: Object.entries(decisions).map(([field_key, d]) => ({
            field_key,
            status: d.status,
            note: d.note,
          })),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        const missing: string[] = d.missing ?? [];
        throw new Error(
          missing.length
            ? `${d.error}: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}`
            : d.error || "Gagal mengirim keputusan"
        );
      }

      if (action === "save") {
        setInfo("Keputusan sementara tersimpan.");
        return;
      }
      onDecided();
    } catch (e) {
      if (isSessionExpired(e)) return;
      setErr(e instanceof Error ? e.message : "Gagal mengirim keputusan");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-jne-navy">Verifikasi Data</h2>
        <p className="text-xs text-zinc-400">{total} field diisi supplier</p>
      </div>

      {!data.can_review && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium leading-relaxed text-amber-800">
          {data.status === "submitted"
            ? `Giliran verifikasi ada di role "${data.stage_label}", bukan role Anda (${data.my_role}). Panel ini hanya bisa dibaca.`
            : `Registrasi berstatus "${STATUS_LABEL[data.status]}" — tidak sedang menunggu verifikasi. Keputusan di bawah adalah riwayat terakhir.`}
        </div>
      )}

      {err && (
        <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-jne-red">
          {err}
        </div>
      )}
      {info && (
        <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          {info}
        </div>
      )}

      {data.can_review && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-jne-border bg-white px-4 py-3 shadow-sm">
          <p className="mr-auto text-xs text-zinc-600">
            <span className="font-bold text-jne-navy">{decidedCount}</span> dari {total} field sudah diputuskan
            {rejectedCount > 0 && <span className="ml-2 font-semibold text-jne-red">· {rejectedCount} ditolak</span>}
          </p>
          <button
            onClick={approveRemaining}
            className="rounded-lg border border-jne-border px-3 py-1.5 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg"
          >
            ✓ Setujui semua yang belum diputuskan
          </button>
          <button
            onClick={() => setDecisions({})}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-500 hover:text-jne-navy"
          >
            Reset
          </button>
        </div>
      )}

      {groups.map((g) => (
        <div key={g.name} className="mb-4 overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
          <h3 className="border-b border-jne-border bg-jne-bg/60 px-5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-jne-navy/70">
            {g.name}
          </h3>
          <ul className="divide-y divide-jne-border/50">
            {g.fields.map((f) => (
              <FieldRow
                key={f.key}
                field={f}
                token={token}
                decision={decisions[f.key]}
                readOnly={!data.can_review}
                onToggle={(status) => toggle(f.key, status)}
                onNote={(note) => setNote(f.key, note)}
              />
            ))}
          </ul>
        </div>
      ))}

      {data.can_review && (
        <div className="sticky bottom-4 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-jne-border bg-white p-4 shadow-md">
          {missingNote ? (
            <p className="mr-auto text-xs font-medium text-jne-red">Field yang ditolak wajib diberi alasan.</p>
          ) : decidedCount < total ? (
            <p className="mr-auto text-xs text-zinc-500">Sisa {total - decidedCount} field belum diputuskan.</p>
          ) : (
            <p className="mr-auto text-xs text-zinc-500">Semua field sudah diputuskan.</p>
          )}

          <button
            onClick={() => send("save")}
            disabled={busy || decidedCount === 0 || missingNote}
            className="rounded-lg border border-jne-navy/20 bg-jne-navy/5 px-4 py-2.5 text-sm font-semibold text-jne-navy transition-all hover:bg-jne-navy/10 disabled:opacity-50"
          >
            Simpan Sementara
          </button>
          <button
            onClick={() => send("submit")}
            disabled={busy || decidedCount < total || missingNote}
            className="rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white transition-all hover:bg-jne-red-dark disabled:opacity-50"
          >
            {busy
              ? "Mengirim…"
              : rejectedCount > 0
                ? `Kirim Keputusan (${rejectedCount} ditolak)`
                : "Setujui & Lanjutkan"}
          </button>
        </div>
      )}
    </section>
  );
}

/** groupFields mempertahankan urutan dari backend, hanya menyatukan yang berdampingan. */
function groupFields(fields: FieldRef[]): { name: string; fields: FieldRef[] }[] {
  const groups: { name: string; fields: FieldRef[] }[] = [];
  fields.forEach((f) => {
    const last = groups[groups.length - 1];
    if (last && last.name === f.group) last.fields.push(f);
    else groups.push({ name: f.group, fields: [f] });
  });
  return groups;
}

function FieldRow({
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
  const approved = decision?.status === "approved";

  return (
    <li className={`px-5 py-3 ${rejected ? "bg-red-50/50" : approved ? "bg-emerald-50/40" : ""}`}>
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
          <Choice
            label="Setuju"
            color="text-emerald-700"
            accent="accent-emerald-600"
            checked={approved}
            disabled={readOnly}
            onChange={() => onToggle("approved")}
          />
          <Choice
            label="Tolak"
            color="text-jne-red"
            accent="accent-red-600"
            checked={rejected}
            disabled={readOnly}
            onChange={() => onToggle("rejected")}
          />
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

function Choice({
  label,
  color,
  accent,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  color: string;
  accent: string;
  checked: boolean;
  disabled: boolean;
  onChange: () => void;
}) {
  return (
    <label className={`flex items-center gap-1.5 font-semibold ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
      <input type="checkbox" disabled={disabled} checked={checked} onChange={onChange} className={`h-4 w-4 ${accent}`} />
      <span className={color}>{label}</span>
    </label>
  );
}
