export function VerificationBadge({ status }: { status: string }) {
  if (status === "verified") {
    return (
      <span className="inline-flex items-center rounded border border-emerald-500/35 bg-emerald-950/45 px-2 py-0.5 text-xs font-medium text-emerald-300">
        Verified
      </span>
    );
  }
  if (status === "awaiting_review") {
    return (
      <span className="inline-flex items-center rounded border border-amber-500/35 bg-amber-950/45 px-2 py-0.5 text-xs font-medium text-amber-300">
        Awaiting review
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded border border-stone-800 bg-stone-800/80 px-2 py-0.5 text-xs font-medium text-slate-400">
      Unassessed
    </span>
  );
}

export function ForecastStatusBadge({ status }: { status: string | null | undefined }) {
  const s = status || "unavailable_model";
  const styles: Record<string, { label: string; cls: string }> = {
    fresh: {
      label: "Fresh (30d)",
      cls: "border-emerald-500/35 bg-emerald-950/45 text-emerald-300",
    },
    stale_repair: {
      label: "Stale (post-repair)",
      cls: "border-amber-500/35 bg-amber-950/45 text-amber-300",
    },
    unavailable_insufficient_history: {
      label: "Unknown history",
      cls: "border-stone-700 bg-stone-800/80 text-slate-300",
    },
    unavailable_basis_mismatch: {
      label: "Basis mismatch",
      cls: "border-stone-700 bg-stone-800/80 text-slate-300",
    },
    unavailable_model: {
      label: "Unavailable",
      cls: "border-stone-700 bg-stone-800/80 text-slate-300",
    },
  };
  const info = styles[s] || styles.unavailable_model;
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium ${info.cls}`}>
      {info.label}
    </span>
  );
}

export function WorkOrderStatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    Open: "border-stone-700 bg-stone-800/80 text-slate-200",
    Assigned: "border-sky-500/35 bg-sky-950/50 text-sky-300",
    "In Progress": "border-amber-500/35 bg-amber-950/45 text-amber-300",
    Closed: "border-emerald-500/35 bg-emerald-950/45 text-emerald-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-semibold ${
        styles[status] || styles.Open
      }`}
    >
      {status}
    </span>
  );
}
