import type { SeverityGrade } from "../lib/api";

const GRADE_STYLES: Record<string, string> = {
  High: "bg-red-950/50 text-red-300 border-red-500/35",
  Critical: "bg-red-950/50 text-red-300 border-red-500/35",
  Moderate: "bg-amber-950/45 text-amber-300 border-amber-500/35",
  Warning: "bg-amber-950/45 text-amber-300 border-amber-500/35",
  Low: "bg-amber-950/45 text-amber-300 border-amber-500/35",
  Normal: "bg-emerald-950/45 text-emerald-300 border-emerald-500/35",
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
