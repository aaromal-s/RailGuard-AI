import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SegmentSummary } from "../lib/api";

interface TracePoint {
  segmentId: number;
  segmentCode: string;
  chainageLabel: string;
  longitudinal: number | null;
  alignment: number | null;
  gauge: number | null;
  twist: number | null;
}

const CHANNELS = [
  { key: "longitudinal", label: "Longitudinal Level (mm)", color: "#14B8A6", limit: 15 },
  { key: "alignment", label: "Alignment Deviation (mm)", color: "#F59E0B", limit: 12 },
  { key: "gauge", label: "Track Gauge (mm)", color: "#38BDF8", limit: 10 },
  { key: "twist", label: "Track Twist (mm)", color: "#FB7185", limit: 8 },
] as const;

export function TrvWaveformStrip({
  segments,
  onSelectSegment,
  onHoverSegment,
}: {
  segments: SegmentSummary[];
  onSelectSegment: (segmentId: number) => void;
  onHoverSegment?: (segmentId: number | null) => void;
}) {
  const tracks = useMemo(
    () => Array.from(new Set(segments.map((s) => s.track_code))).sort(),
    [segments]
  );
  const [activeTrack, setActiveTrack] = useState<string>(tracks[0] || "DOWN");
  const currentTrack = tracks.includes(activeTrack) ? activeTrack : tracks[0] || "DOWN";

  const traceData: TracePoint[] = useMemo(() => {
    return segments
      .filter((s) => s.track_code === currentTrack)
      .sort((a, b) => a.start_chainage_m - b.start_chainage_m)
      .map((s) => ({
        segmentId: s.id,
        segmentCode: s.segment_code,
        chainageLabel: `${s.start_chainage_m.toFixed(0)}m`,
        longitudinal: s.latest.observed_longitudinal_mm,
        alignment: s.latest.observed_alignment_mm ?? null,
        gauge: s.latest.observed_gauge_mm ?? null,
        twist: s.latest.observed_twist_mm ?? null,
      }));
  }, [segments, currentTrack]);

  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0B1220] p-4 text-slate-100 shadow-lg">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div>
          <h3 className="text-sm font-bold tracking-tight text-white">
            TRV Multi-Channel Geometry Strip Chart
          </h3>
          <p className="text-[11px] text-slate-400">
            Synchronized 4-channel linear track recording trace (0 m → 1200 m) · click any point to inspect
          </p>
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0D1424]/5 p-0.5 text-[11px]">
          {tracks.map((tr) => (
            <button
              key={tr}
              type="button"
              onClick={() => setActiveTrack(tr)}
              className={`rounded-md px-2.5 py-1 font-mono font-semibold transition ${
                currentTrack === tr ? "bg-[#0D9488] text-white" : "text-slate-300 hover:text-white"
              }`}
            >
              TRACK {tr}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        {CHANNELS.map((ch, idx) => (
          <div key={ch.key} className="rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2">
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-2 font-mono font-semibold" style={{ color: ch.color }}>
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: ch.color }} />
                {ch.label}
              </span>
              <span className="font-mono text-[10px] text-slate-400">EN Limit: {ch.limit} mm</span>
            </div>
            <div className="h-20 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={traceData}
                  syncId="trv-waveform"
                  onMouseMove={(state: { activePayload?: Array<{ payload: TracePoint }> }) => {
                    const segId = state?.activePayload?.[0]?.payload?.segmentId;
                    if (segId) onHoverSegment?.(segId);
                  }}
                  onMouseLeave={() => onHoverSegment?.(null)}
                  onClick={(state: { activePayload?: Array<{ payload: TracePoint }> }) => {
                    const segId = state?.activePayload?.[0]?.payload?.segmentId;
                    if (segId) onSelectSegment(segId);
                  }}
                >
                  <CartesianGrid strokeDasharray="2 3" stroke="rgba(148,163,184,0.14)" />
                  <XAxis
                    dataKey="chainageLabel"
                    hide={idx !== CHANNELS.length - 1}
                    tick={{ fontSize: 10, fill: "#94a3b8" }}
                    stroke="#334155"
                  />
                  <YAxis width={32} tick={{ fontSize: 9, fill: "#94a3b8" }} stroke="#334155" />
                  <ReferenceLine y={ch.limit} stroke="#ef4444" strokeDasharray="3 3" strokeOpacity={0.75} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#020617",
                      border: "1px solid rgba(255,255,255,0.15)",
                      borderRadius: "8px",
                      fontSize: "11px",
                      color: "#f8fafc",
                    }}
                    formatter={(v: unknown) => [`${v !== null && v !== undefined ? Number(v).toFixed(2) : "—"} mm`, ch.label]}
                  />
                  <Line
                    type="monotone"
                    dataKey={ch.key}
                    stroke={ch.color}
                    strokeWidth={2}
                    dot={{ r: 2.5, fill: ch.color }}
                    activeDot={{ r: 5, stroke: "#ffffff", strokeWidth: 1.5 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
