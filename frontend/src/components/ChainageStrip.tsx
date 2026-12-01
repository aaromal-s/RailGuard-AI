import { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Radio } from "lucide-react";
import { formatMm } from "../lib/api";

export interface ChainageSegmentNode {
  segment_id: number;
  segment_code: string;
  track_code: string;
  start_chainage_m: number;
  end_chainage_m: number;
  effective_grade: string;
  verification_status?: string;
  observed_longitudinal_mm: number | null;
  forecast_status?: string | null;
  forecasted_change_mm?: number | null;
}

const CELL_STYLES: Record<string, { bg: string; bar: string; ring: string }> = {
  High: {
    bg: "bg-gradient-to-b from-red-600 to-red-700 text-white border-red-800 shadow-sm shadow-red-900/15",
    bar: "bg-red-300/60",
    ring: "ring-red-500",
  },
  Moderate: {
    bg: "bg-gradient-to-b from-amber-400 to-amber-500 text-slate-950 border-amber-600 shadow-sm shadow-amber-900/10",
    bar: "bg-amber-900/20",
    ring: "ring-amber-500",
  },
  Low: {
    bg: "bg-gradient-to-b from-blue-600 to-blue-700 text-white border-blue-800 shadow-sm shadow-blue-900/10",
    bar: "bg-blue-200/50",
    ring: "ring-blue-500",
  },
  Normal: {
    bg: "bg-gradient-to-b from-slate-100 to-slate-200 text-slate-800 border-slate-300",
    bar: "bg-slate-400/40",
    ring: "ring-slate-500",
  },
};

export function ChainageStrip({
  segments,
  selectedSegmentId,
  onSelect,
}: {
  segments: ChainageSegmentNode[];
  selectedSegmentId?: number | null;
  onSelect: (segmentId: number) => void;
}) {
  const [hoveredSeg, setHoveredSeg] = useState<ChainageSegmentNode | null>(null);
  const [isScanning, setIsScanning] = useState(false);

  const byTrack = segments.reduce<Record<string, ChainageSegmentNode[]>>((acc, seg) => {
    (acc[seg.track_code] = acc[seg.track_code] || []).push(seg);
    return acc;
  }, {});

  const trackKeys = Object.keys(byTrack).sort();
  if (trackKeys.length === 0) return null;

  const activePreview =
    hoveredSeg || segments.find((s) => s.segment_id === selectedSegmentId) || null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-slate-500">
          Interactive dual-track 100 m geometry strip · click any block to inspect
        </span>
        <button
          type="button"
          onClick={() => setIsScanning((prev) => !prev)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
            isScanning
              ? "border-[#2376E8]/40 bg-[#2376E8]/10 text-[#2376E8] shadow-sm"
              : "border-slate-200/80 bg-white/80 text-slate-700 hover:bg-white"
          }`}
        >
          <Radio className={`h-3.5 w-3.5 ${isScanning ? "animate-rail-pulse text-[#2376E8]" : "text-slate-500"}`} />
          <span>{isScanning ? "Stop Corridor Scan" : "Scan Corridor"}</span>
        </button>
      </div>
      {trackKeys.map((track) => {
        const list = [...byTrack[track]].sort((a, b) => a.start_chainage_m - b.start_chainage_m);
        return (
          <div
            key={track}
            className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 shadow-inner"
          >
            <div className="mb-2 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 items-center rounded bg-slate-900 px-2 font-mono text-[11px] font-semibold text-white">
                  TRACK {track}
                </span>
                <span className="text-[11px] text-slate-500">
                  {list.length} × 100 m blocks
                </span>
              </div>
              <span className="font-mono text-[11px] font-medium tabular-nums text-slate-600">
                {list[0]?.start_chainage_m.toFixed(0)} m ━━ {list[list.length - 1]?.end_chainage_m.toFixed(0)} m
              </span>
            </div>

            {/* Dual-rail schematic wrapper */}
            <div className="relative overflow-hidden py-1">
              {isScanning ? (
                <div
                  aria-hidden="true"
                  className="animate-lidar-x pointer-events-none absolute inset-y-0 z-20 w-14 -skew-x-6 bg-gradient-to-r from-transparent via-[#2376E8]/25 to-transparent"
                >
                  <div className="mx-auto h-full w-0.5 bg-[#2376E8] shadow-[0_0_12px_#2376E8]" />
                </div>
              ) : null}
              {/* Top & bottom sleeper rail lines */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 border-y-2 border-dashed border-slate-300/90 py-3"
              />
              <div className="relative z-10 grid grid-cols-4 gap-1.5 sm:grid-cols-6 md:grid-cols-12">
                {list.map((seg) => {
                  const isSelected = selectedSegmentId === seg.segment_id;
                  const st = CELL_STYLES[seg.effective_grade] || CELL_STYLES.Normal;
                  const awaiting = seg.verification_status === "awaiting_review";
                  const pctFill = Math.min(
                    100,
                    Math.max(8, ((seg.observed_longitudinal_mm ?? 0) / 28) * 100)
                  );
                  return (
                    <button
                      key={seg.segment_id}
                      type="button"
                      onMouseEnter={() => setHoveredSeg(seg)}
                      onMouseLeave={() => setHoveredSeg(null)}
                      onClick={() => onSelect(seg.segment_id)}
                      title={`${seg.segment_code} (${seg.start_chainage_m}–${seg.end_chainage_m}m) • ${seg.effective_grade} • ${formatMm(seg.observed_longitudinal_mm)}`}
                      className={`group relative overflow-hidden rounded-lg border px-2 py-2 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-blue-500 ${st.bg} ${
                        isSelected ? "ring-2 ring-slate-950 ring-offset-2 -translate-y-0.5 shadow-md" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 font-mono text-[10px] font-semibold tabular-nums">
                        <span>{seg.start_chainage_m.toFixed(0)}m</span>
                        {awaiting && seg.effective_grade === "High" ? (
                          <span
                            className="h-2 w-2 rounded-full bg-white animate-rail-pulse"
                            title="High awaiting review"
                          />
                        ) : (
                          <span className="opacity-85">{seg.effective_grade.slice(0, 3).toUpperCase()}</span>
                        )}
                      </div>
                      <div className="mt-1 text-xs font-bold tabular-nums tracking-tight">
                        {seg.observed_longitudinal_mm !== null
                          ? `${seg.observed_longitudinal_mm.toFixed(1)}`
                          : "—"}
                        <span className="ml-0.5 text-[9px] font-normal opacity-80">mm</span>
                      </div>
                      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-black/15">
                        <div className={`h-full rounded-full ${st.bar}`} style={{ width: `${pctFill}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}

      {/* Interactive Live Inspector Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="h-2.5 w-2.5 rounded-sm bg-red-600" /> High
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" /> Moderate
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="h-2.5 w-2.5 rounded-sm bg-blue-600" /> Low
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" /> Normal
          </span>
          <span className="hidden text-slate-300 sm:inline">|</span>
          <span className="hidden items-center gap-1 text-slate-500 sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-red-600 animate-rail-pulse" /> Pulse = High awaiting review
          </span>
        </div>

        {activePreview ? (
          <div className="liquid-glass-dark animate-fade-up flex flex-wrap items-center gap-3 rounded-xl px-3 py-1.5 text-[11px] text-slate-100 shadow-md">
            <span className="font-mono font-semibold text-blue-300">{activePreview.segment_code}</span>
            <span className="tabular-nums">
              Latest: <strong>{formatMm(activePreview.observed_longitudinal_mm)}</strong>
            </span>
            {activePreview.forecasted_change_mm !== undefined && activePreview.forecasted_change_mm !== null ? (
              <span className="tabular-nums text-amber-300">
                30d Δ: <strong>{formatMm(activePreview.forecasted_change_mm, true)}</strong>
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1 text-slate-300">
              {activePreview.verification_status === "verified" ? (
                <CheckCircle2 className="h-3 w-3 text-emerald-400" />
              ) : activePreview.effective_grade === "High" ? (
                <AlertTriangle className="h-3 w-3 text-red-400" />
              ) : (
                <Clock className="h-3 w-3 text-amber-400" />
              )}
              <span>{activePreview.verification_status === "verified" ? "Verified" : "Awaiting review"}</span>
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-slate-400">Hover or select any segment block to inspect telemetry</span>
        )}
      </div>
    </div>
  );
}
