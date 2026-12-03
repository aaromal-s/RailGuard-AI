import { Activity, Cpu, Database, Eye, ShieldCheck } from "lucide-react";
import type { SegmentSummary } from "../lib/api";

export function SensorHealthMatrix({ segments }: { segments: SegmentSummary[] }) {
  const total = Math.max(1, segments.length);

  const channels = [
    {
      label: "Longitudinal Level",
      unit: "25m chord",
      present: segments.filter((s) => s.latest.observed_longitudinal_mm !== null).length,
      flagged: segments.filter((s) => s.latest.quality_status === "flagged_review").length,
    },
    {
      label: "Alignment Deviation",
      unit: "mm lateral",
      present: segments.filter((s) => s.latest.observed_alignment_mm !== null && s.latest.observed_alignment_mm !== undefined).length,
      flagged: 0,
    },
    {
      label: "Track Gauge",
      unit: "1435mm nom.",
      present: segments.filter((s) => s.latest.observed_gauge_mm !== null && s.latest.observed_gauge_mm !== undefined).length,
      flagged: 0,
    },
    {
      label: "Cross Level",
      unit: "cant diff.",
      present: segments.filter((s) => s.latest.observed_cross_level_mm !== null && s.latest.observed_cross_level_mm !== undefined).length,
      flagged: 0,
    },
    {
      label: "Track Twist",
      unit: "3m base",
      present: segments.filter((s) => s.latest.observed_twist_mm !== null && s.latest.observed_twist_mm !== undefined).length,
      flagged: 0,
    },
  ];

  const basisMismatchCount = segments.filter(
    (s) => s.latest.forecast_status === "unavailable_basis_mismatch"
  ).length;
  const freshForecastCount = segments.filter((s) => s.latest.forecast_status === "fresh").length;
  const activeVersion = segments.find((s) => s.latest.model_version_tag)?.latest.model_version_tag || "demo-v1.0.0";

  return (
    <div className="liquid-glass animate-fade-up rounded-2xl p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#F8FAFC]">
            <Cpu className="h-4 w-4 text-[#FACC15]" />
            <span>TRV Sensor Telemetry &amp; Model Pipeline Matrix</span>
          </h2>
          <p className="text-[11px] text-slate-400">
            Channel coverage, measurement basis parity, and deployed AI model heartbeat
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10px]">
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-950/45 px-2.5 py-0.5 font-mono font-semibold text-emerald-300">
            <ShieldCheck className="h-3 w-3" />
            Tabular: {activeVersion}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-orange-500/40 bg-orange-950/45 px-2.5 py-0.5 font-mono font-semibold text-[#FACC15]">
            <Eye className="h-3 w-3" />
            Vision: vision-v1.0.0
          </span>
        </div>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
        {channels.map((ch) => {
          const pct = Math.round((ch.present / total) * 100);
          const healthy = pct >= 90 && ch.flagged === 0;
          return (
            <div
              key={ch.label}
              className="rounded-xl border border-stone-800 bg-[#0C0A09]/80 p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate font-semibold text-slate-200">{ch.label}</span>
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    healthy ? "bg-emerald-500" : "bg-amber-400 animate-rail-pulse"
                  }`}
                />
              </div>
              <div className="mt-1.5 flex items-baseline justify-between">
                <span className="font-mono text-base font-bold tabular-nums text-white">{pct}%</span>
                <span className="text-[10px] text-slate-400">{ch.unit}</span>
              </div>
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-stone-800">
                <div
                  className={`h-full rounded-full ${healthy ? "bg-[#FACC15]" : "bg-amber-500"}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}

        <div className="rounded-xl border border-stone-800 bg-[#0C0A09]/80 p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-200">Basis Parity</span>
            <Database className="h-3.5 w-3.5 text-[#FACC15]" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-mono text-base font-bold tabular-nums text-white">
              {freshForecastCount}/{segments.length}
            </span>
            <span className="text-[10px] text-slate-400">fresh 30d</span>
          </div>
          <div className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-400">
            <Activity className="h-3 w-3 text-amber-400" />
            <span>{basisMismatchCount} basis mismatch</span>
          </div>
        </div>
      </div>
    </div>
  );
}
