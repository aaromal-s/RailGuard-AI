import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { AnimatedCounter } from "./AnimatedCounter";

export function KpiCard({
  label,
  value,
  sublabel,
  icon: Icon,
  tone = "primary",
  to,
  linkLabel,
  decimals = 0,
  suffix = "",
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: "primary" | "normal" | "warning" | "critical" | "neutral";
  to?: string;
  linkLabel?: string;
  decimals?: number;
  suffix?: string;
}) {
  const toneStyles: Record<string, { bar: string; iconBox: string }> = {
    primary: { bar: "bg-[#2376E8]", iconBox: "bg-[#2376E8]/12 text-[#2376E8]" },
    normal: { bar: "bg-emerald-600", iconBox: "bg-emerald-500/12 text-emerald-700" },
    warning: { bar: "bg-amber-500", iconBox: "bg-amber-500/12 text-amber-700" },
    critical: { bar: "bg-red-600", iconBox: "bg-red-500/12 text-red-700" },
    neutral: { bar: "bg-slate-600", iconBox: "bg-slate-500/12 text-slate-700" },
  };
  const st = toneStyles[tone] || toneStyles.primary;

  const content = (
    <div className="liquid-card animate-fade-up flex h-full flex-col justify-between rounded-2xl p-4">
      <div className={`absolute inset-x-0 top-0 h-1 ${st.bar}`} />
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-600">{label}</span>
          <span className={`rounded-xl p-1.5 backdrop-blur-sm ${st.iconBox}`}>
            <Icon className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <span className="text-2xl font-bold tabular-nums text-slate-900">
            {typeof value === "number" ? (
              <AnimatedCounter value={value} decimals={decimals} suffix={suffix} />
            ) : (
              value
            )}
          </span>
          {sublabel ? <span className="text-[11px] text-slate-500 tabular-nums">{sublabel}</span> : null}
        </div>
      </div>
      {linkLabel ? (
        <div className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#2376E8]">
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
