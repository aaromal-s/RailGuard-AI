import type { SeverityGrade } from "../lib/api";

const GRADE_STYLES: Record<string, string> = {
  High: "bg-red-50 text-red-800 border-red-200",
  Critical: "bg-red-50 text-red-800 border-red-200",
  Moderate: "bg-amber-50 text-amber-800 border-amber-200",
  Warning: "bg-amber-50 text-amber-800 border-amber-200",
  Low: "bg-amber-50/60 text-amber-800 border-amber-200",
  Normal: "bg-emerald-50 text-emerald-800 border-emerald-200",
};

const GRADE_DOT: Record<string, string> = {
  High: "bg-red-600",
  Critical: "bg-red-600",
  Moderate: "bg-amber-500",
  Warning: "bg-amber-500",
  Low: "bg-amber-400",
  Normal: "bg-emerald-600",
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
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-tight ${cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      <span>{g}</span>
      {suffix ? <span className="font-normal opacity-80">{suffix}</span> : null}
    </span>
  );
}
