export function VerificationBadge({ status }: { status: string }) {
  if (status === "verified") {
    return (
      <span className="inline-flex items-center rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
        Verified
      </span>
    );
  }
  if (status === "awaiting_review") {
    return (
      <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
        Awaiting review
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
      Unassessed
    </span>
  );
}

export function ForecastStatusBadge({ status }: { status: string | null | undefined }) {
  const s = status || "unavailable_model";
  const styles: Record<string, { label: string; cls: string }> = {
    fresh: {
      label: "Fresh (30d)",
      cls: "border-emerald-200 bg-emerald-50 text-emerald-800",
    },
    stale_repair: {
      label: "Stale (post-repair)",
      cls: "border-amber-300 bg-amber-50 text-amber-900",
    },
    unavailable_insufficient_history: {
      label: "Unknown history",
      cls: "border-slate-300 bg-slate-100 text-slate-700",
    },
    unavailable_basis_mismatch: {
      label: "Basis mismatch",
      cls: "border-slate-300 bg-slate-100 text-slate-700",
    },
    unavailable_model: {
      label: "Unavailable",
      cls: "border-slate-300 bg-slate-100 text-slate-700",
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
    Open: "border-slate-300 bg-slate-100 text-slate-800",
    Assigned: "border-blue-300 bg-blue-50 text-blue-800",
    "In Progress": "border-amber-300 bg-amber-50 text-amber-900",
    Closed: "border-emerald-300 bg-emerald-50 text-emerald-800",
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
