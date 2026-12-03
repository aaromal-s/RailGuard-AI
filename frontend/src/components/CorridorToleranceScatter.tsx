import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Cell,
  ReferenceArea,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import type { SegmentSummary } from "../lib/api";

type ChannelKey = "longitudinal" | "alignment" | "gauge" | "twist";

const CHANNEL_META: Record<
  ChannelKey,
  { label: string; unit: string; warnLow: number; critLow: number; maxY: number }
> = {
  longitudinal: { label: "Longitudinal Level", unit: "mm", warnLow: 6, critLow: 15, maxY: 32 },
  alignment: { label: "Alignment", unit: "mm", warnLow: 6, critLow: 12, maxY: 22 },
  gauge: { label: "Gauge Deviation", unit: "mm", warnLow: 5, critLow: 10, maxY: 18 },
  twist: { label: "Track Twist", unit: "mm", warnLow: 4, critLow: 8, maxY: 14 },
};

export function CorridorToleranceScatter({
  segments,
  selectedSegmentId,
  hoveredSegmentId,
  onSelectSegment,
  onHoverSegment,
}: {
  segments: SegmentSummary[];
  selectedSegmentId?: number | null;
  hoveredSegmentId?: number | null;
  onSelectSegment: (segmentId: number) => void;
  onHoverSegment?: (segmentId: number | null) => void;
}) {
  const [channel, setChannel] = useState<ChannelKey>("longitudinal");
  const meta = CHANNEL_META[channel];

  const points = useMemo(() => {
    return segments
      .map((s) => {
        const val =
          channel === "longitudinal"
            ? s.latest.observed_longitudinal_mm
            : channel === "alignment"
              ? s.latest.observed_alignment_mm
              : channel === "gauge"
                ? s.latest.observed_gauge_mm
                : s.latest.observed_twist_mm;
        if (val === null || val === undefined) return null;
        return {
          id: s.id,
          code: s.segment_code,
          track: s.track_code,
          chainageM: Math.round((s.start_chainage_m + s.end_chainage_m) / 2),
          value: Number(val.toFixed(2)),
          grade: s.latest.effective_grade || "Normal",
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [segments, channel]);

  const counts = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let safe = 0;
    for (const p of points) {
      if (p.value >= meta.critLow) critical += 1;
      else if (p.value >= meta.warnLow) warning += 1;
      else safe += 1;
    }
    const total = Math.max(1, points.length);
    const healthPct = Math.round(((safe + warning * 0.4) / total) * 100);
    return { critical, warning, safe, total: points.length, healthPct };
  }, [points, meta]);

  // SVG Donut Ring geometry
  const radius = 38;
  const circ = 2 * Math.PI * radius;
  const safeLen = (counts.safe / Math.max(1, counts.total)) * circ;
  const warnLen = (counts.warning / Math.max(1, counts.total)) * circ;
  const critLen = Math.max(0, circ - safeLen - warnLen);

  return (
    <div className="liquid-glass-dark animate-fade-up rounded-2xl p-4 text-[#F8FAFC]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div>
          <h3 className="text-sm font-bold tracking-tight text-white">
            EN 13848 Tolerance Envelope &amp; Health Index
          </h3>
          <p className="text-[11px] text-slate-400">
            Chainage measurements plotted inside Safe, Warning, and Critical engineering bounds · click any node
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-white/15 bg-[#181412]/5 p-0.5 text-[11px]">
          {(Object.keys(CHANNEL_META) as ChannelKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setChannel(key)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                channel === key ? "bg-[#F97316] text-white" : "text-slate-300 hover:text-white"
              }`}
            >
              {CHANNEL_META[key].label.split(" ")[0]}
            </button>
          ))}
        </div>
      </div>

      <div className="grid items-center gap-4 md:grid-cols-12">
        {/* Left Ring Gauge Summary (Cemit Visualizer Style) */}
        <div className="flex flex-row items-center justify-around gap-4 rounded-xl border border-white/10 bg-[#181412]/[0.03] p-3.5 md:col-span-4 md:flex-col md:justify-center">
          <div className="relative h-28 w-28 shrink-0">
            <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
              <circle cx="50" cy="50" r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="10" />
              <circle
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke="#22c55e"
                strokeWidth="10"
                strokeDasharray={`${safeLen} ${circ}`}
                strokeDashoffset={0}
              />
              <circle
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke="#eab308"
                strokeWidth="10"
                strokeDasharray={`${warnLen} ${circ}`}
                strokeDashoffset={-safeLen}
              />
              <circle
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke="#ef4444"
                strokeWidth="10"
                strokeDasharray={`${critLen} ${circ}`}
                strokeDashoffset={-(safeLen + warnLen)}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xl font-bold tabular-nums text-white">{counts.healthPct}%</span>
              <span className="text-[9px] uppercase tracking-wider text-slate-400">Compliance</span>
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-red-400">Critical (≥{meta.critLow}{meta.unit})</span>
              <span className="font-mono text-sm font-bold tabular-nums text-white">{counts.critical}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-amber-400">Warning ({meta.warnLow}–{meta.critLow})</span>
              <span className="font-mono text-sm font-bold tabular-nums text-white">{counts.warning}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-emerald-400">Safe (&lt;{meta.warnLow}{meta.unit})</span>
              <span className="font-mono text-sm font-bold tabular-nums text-white">{counts.safe}</span>
            </div>
          </div>
        </div>

        {/* Right Tolerance Envelope Scatter Plot */}
        <div className="h-56 w-full md:col-span-8">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 10, right: 14, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
              <XAxis
                type="number"
                dataKey="chainageM"
                name="Chainage"
                domain={[0, 1200]}
                unit="m"
                tick={{ fontSize: 10, fill: "#94a3b8" }}
                stroke="#475569"
              />
              <YAxis
                type="number"
                dataKey="value"
                name={meta.label}
                domain={[0, meta.maxY]}
                unit={` ${meta.unit}`}
                tick={{ fontSize: 10, fill: "#94a3b8" }}
                stroke="#475569"
              />
              <ZAxis range={[55, 85]} />
              <ReferenceArea y1={0} y2={meta.warnLow} fill="#16a34a" fillOpacity={0.22} />
              <ReferenceArea y1={meta.warnLow} y2={meta.critLow} fill="#d97706" fillOpacity={0.22} />
              <ReferenceArea y1={meta.critLow} y2={meta.maxY} fill="#dc2626" fillOpacity={0.24} />
              <Tooltip
                cursor={{ stroke: "#FACC15", strokeDasharray: "3 3" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0].payload as (typeof points)[number];
                  return (
                    <div className="rounded-lg border border-white/15 bg-[#0C0A09]/95 px-3 py-2 text-xs text-[#F8FAFC] shadow-xl">
                      <div className="font-mono font-bold text-amber-300">{p.code}</div>
                      <div className="mt-0.5 tabular-nums">
                        {meta.label}: <strong>{p.value} {meta.unit}</strong>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Chainage {p.chainageM} m · Grade {p.grade}
                      </div>
                    </div>
                  );
                }}
              />
              <Scatter
                name={meta.label}
                data={points}
                className="cursor-pointer"
                onMouseEnter={(node: { id?: number }) => {
                  if (node?.id) onHoverSegment?.(node.id);
                }}
                onMouseLeave={() => onHoverSegment?.(null)}
                onClick={(node: { id?: number }) => {
                  if (node?.id) onSelectSegment(node.id);
                }}
              >
                {points.map((p) => {
                  const isSel = p.id === selectedSegmentId || p.id === hoveredSegmentId;
                  const fill =
                    p.value >= meta.critLow
                      ? "#f87171"
                      : p.value >= meta.warnLow
                        ? "#fbbf24"
                        : "#ffffff";
                  return (
                    <Cell
                      key={p.id}
                      fill={fill}
                      stroke={isSel ? "#FACC15" : "#1c1917"}
                      strokeWidth={isSel ? 3.5 : 1.2}
                    />
                  );
                })}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
