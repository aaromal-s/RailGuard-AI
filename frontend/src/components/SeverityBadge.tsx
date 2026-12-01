import type { SeverityGrade } from "../lib/api";

const GRADE_STYLES: Record<string, string> = {
  High: "bg-red-50 text-red-800 border-red-300 ring-red-600/15",
  Moderate: "bg-amber-50 text-amber-800 border-amber-300 ring-amber-600/15",
  Low: "bg-blue-50 text-blue-800 border-blue-300 ring-blue-600/15",
  Normal: "bg-slate-100 text-slate-700 border-slate-300 ring-slate-500/15",
};

const GRADE_DOT: Record<string, string> = {
  High: "bg-red-600",
  Moderate: "bg-amber-500",
  Low: "bg-blue-600",
  Normal: "bg-slate-500",
};

export function SeverityBadge({
  grade,
  suffix,
}: {
  grade: SeverityGrade | string | null | undefined;
  suffix?: string;
}) {
  const g = grade || "Normal";
  const cls = GRADE_STYLES[g] || GRADE_STYLES.Normal;
  const dot = GRADE_DOT[g] || GRADE_DOT.Normal;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-semibold tracking-tight ${cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      <span>{g}</span>
      {suffix ? <span className="font-normal opacity-80">{suffix}</span> : null}
    </span>
  );
}
