import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { AnimatedCounter } from "./AnimatedCounter";

export function KpiCard({
  label,
  value,
  sublabel,
  deltaLabel,
  deltaTone = "neutral",
  sparkline,
  icon: Icon,
  tone = "primary",
  to,
  linkLabel,
  decimals = 0,
  suffix = "",
  compact = false,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  deltaLabel?: string;
  deltaTone?: "good" | "bad" | "neutral";
  sparkline?: number[];
  icon: React.ComponentType<{ className?: string }>;
  tone?: "primary" | "normal" | "warning" | "critical" | "neutral";
  to?: string;
  linkLabel?: string;
  decimals?: number;
  suffix?: string;
  compact?: boolean;
}) {
  const toneStyles: Record<string, { bar: string; iconBox: string; stroke: string }> = {
    primary: { bar: "bg-[#0D9488]", iconBox: "bg-[#0D9488]/12 text-[#14B8A6]", stroke: "#0D9488" },
    normal: { bar: "bg-emerald-600", iconBox: "bg-emerald-500/12 text-emerald-400", stroke: "#16a34a" },
    warning: { bar: "bg-amber-500", iconBox: "bg-amber-500/12 text-amber-400", stroke: "#d97706" },
    critical: { bar: "bg-red-600", iconBox: "bg-red-500/12 text-red-400", stroke: "#dc2626" },
    neutral: { bar: "bg-slate-600", iconBox: "bg-slate-500/12 text-slate-300", stroke: "#475569" },
  };
  const st = toneStyles[tone] || toneStyles.primary;

  const sparkPoints = (() => {
    if (!sparkline || sparkline.length < 2) return null;
    const min = Math.min(...sparkline);
    const max = Math.max(...sparkline);
    const span = Math.max(0.01, max - min);
    return sparkline
      .map((v, i) => {
        const x = (i / (sparkline.length - 1)) * 68;
        const y = 18 - ((v - min) / span) * 14;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  })();

  const deltaClass =
    deltaTone === "bad"
      ? "bg-red-950/50 text-red-400 border-red-500/35"
      : deltaTone === "good"
        ? "bg-emerald-950/45 text-emerald-400 border-emerald-500/35"
        : "bg-slate-800/80 text-slate-400 border-slate-800";

  const content = compact ? (
    <div className="liquid-card animate-fade-up flex h-full flex-col justify-between rounded-xl px-3 py-2.5">
      <div className={`absolute inset-x-0 top-0 h-0.5 ${st.bar}`} />
      <div className="flex items-center justify-between gap-1.5">
        <span className="truncate text-[11px] font-medium text-slate-400">{label}</span>
        <span className={`rounded-lg p-1 ${st.iconBox}`}>
          <Icon className="h-3.5 w-3.5" />
        </span>
      </div>
      <div className="mt-1 flex items-end justify-between gap-2">
        <div className="flex items-baseline gap-1.5">
          <span className="text-lg font-bold tabular-nums text-slate-100">
            {typeof value === "number" ? (
              <AnimatedCounter value={value} decimals={decimals} suffix={suffix} />
            ) : (
              value
            )}
          </span>
          {sublabel ? <span className="text-[10px] text-slate-400 tabular-nums">{sublabel}</span> : null}
        </div>
        {sparkPoints ? (
          <svg width="52" height="16" viewBox="0 0 68 22" className="shrink-0 overflow-visible" aria-hidden="true">
            <polyline
              fill="none"
              stroke={st.stroke}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={sparkPoints}
            />
          </svg>
        ) : null}
      </div>
    </div>
  ) : (
    <div className="liquid-card animate-fade-up flex h-full flex-col justify-between rounded-2xl p-4">
      <div className={`absolute inset-x-0 top-0 h-1 ${st.bar}`} />
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-400">{label}</span>
          <span className={`rounded-xl p-1.5 backdrop-blur-sm ${st.iconBox}`}>
            <Icon className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2 flex items-end justify-between gap-2">
          <div>
            <span className="text-2xl font-bold tabular-nums text-slate-100">
              {typeof value === "number" ? (
                <AnimatedCounter value={value} decimals={decimals} suffix={suffix} />
              ) : (
                value
              )}
            </span>
            {sublabel ? (
              <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">{sublabel}</div>
            ) : null}
          </div>
          {sparkPoints ? (
            <svg width="70" height="22" viewBox="0 0 68 22" className="shrink-0 overflow-visible" aria-hidden="true">
              <polyline
                fill="none"
                stroke={st.stroke}
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={sparkPoints}
              />
            </svg>
          ) : null}
        </div>
        {deltaLabel ? (
          <div className="mt-2">
            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${deltaClass}`}>
              {deltaLabel}
            </span>
          </div>
        ) : null}
      </div>
      {linkLabel ? (
        <div className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#14B8A6]">
          <span>{linkLabel}</span>
          <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
        </div>
      ) : null}
    </div>
  );

  if (to) {
    return (
      <Link to={to} className="group block h-full">
        {content}
      </Link>
    );
  }
  return content;
}
