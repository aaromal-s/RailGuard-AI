import { useEffect, useState } from "react";
import { AlertTriangle, Camera, CheckCircle2, Clock, Pause, Play, Radio, RotateCcw } from "lucide-react";
import { formatMm } from "../lib/api";
import type { CorridorTimelineResponse, RecentVisionSummary } from "../lib/railguardService";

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
    bg: "bg-gradient-to-b from-slate-800 to-slate-900 text-slate-200 border-slate-700",
    bar: "bg-slate-400/35",
    ring: "ring-slate-400",
  },
};

export function ChainageStrip({
  segments,
  selectedSegmentId,
  hoveredSegmentId,
  onSelect,
  onHover,
  highlightedGrades,
  visionBySegment,
  timeline,
}: {
  segments: ChainageSegmentNode[];
  selectedSegmentId?: number | null;
  hoveredSegmentId?: number | null;
  onSelect: (segmentId: number) => void;
  onHover?: (segmentId: number | null) => void;
  highlightedGrades?: string[] | null;
  visionBySegment?: Record<string, RecentVisionSummary>;
  timeline?: CorridorTimelineResponse | null;
}) {
  const [hoveredSeg, setHoveredSeg] = useState<ChainageSegmentNode | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanTick, setScanTick] = useState(0);
  const [activePeriodIdx, setActivePeriodIdx] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const periods = timeline?.periods || [];
  useEffect(() => {
    if (!isScanning) return;
    const t = window.setInterval(() => {
      setScanTick((prev) => (prev + 1) % 12);
    }, 280);
    return () => window.clearInterval(t);
  }, [isScanning]);

  useEffect(() => {
    if (!isPlaying || periods.length === 0) return;
    const timer = window.setInterval(() => {
      setActivePeriodIdx((prev) => {
        if (prev === null || prev >= periods.length - 1) return 0;
        return prev + 1;
      });
    }, 950);
    return () => window.clearInterval(timer);
  }, [isPlaying, periods.length]);

  const activePeriod = activePeriodIdx !== null ? periods[activePeriodIdx] : null;
  const periodSnapshot = activePeriod && timeline ? timeline.snapshots[activePeriod] : null;

  const displaySegments = periodSnapshot
    ? segments.map((s) => {
        const snap = periodSnapshot.segments[String(s.segment_id)];
        if (!snap) return s;
        return {
          ...s,
          effective_grade: snap.effective_grade,
          observed_longitudinal_mm: snap.observed_longitudinal_mm,
          verification_status: snap.verification_status,
          forecasted_change_mm: snap.forecasted_change_mm,
        };
      })
    : segments;

  const byTrack = displaySegments.reduce<Record<string, ChainageSegmentNode[]>>((acc, seg) => {
    (acc[seg.track_code] = acc[seg.track_code] || []).push(seg);
    return acc;
  }, {});

  const trackKeys = Object.keys(byTrack).sort();
  if (trackKeys.length === 0) return null;

  const activePreview =
    hoveredSeg ||
    displaySegments.find((s) => s.segment_id === (hoveredSegmentId ?? selectedSegmentId)) ||
    null;

  const lidarChainage = scanTick * 100;
  const lidarMatch = isScanning
    ? displaySegments.filter((s) => Math.round(s.start_chainage_m) === lidarChainage)
    : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-slate-400">
            Interactive dual-track 100 m geometry strip · click any block to inspect
          </span>
          {activePeriod ? (
            <span className="rounded-full bg-[#0D9488]/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#14B8A6]">
              Replay: {activePeriod}
            </span>
          ) : null}
          {isScanning && lidarMatch.length > 0 ? (
            <span className="rounded-full border border-teal-500/35 bg-teal-950/60 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#14B8A6]">
              LiDAR {lidarChainage}m:{" "}
              {lidarMatch.map((m) => `${m.track_code} ${formatMm(m.observed_longitudinal_mm)}`).join(" · ")}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {periods.length > 1 ? (
            <div className="flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  if (activePeriodIdx === null) setActivePeriodIdx(0);
                  setIsPlaying((p) => !p);
                }}
                aria-label={isPlaying ? "Pause timeline replay" : "Play timeline replay"}
                className="inline-flex items-center gap-1 font-semibold text-[#14B8A6] hover:underline"
              >
                {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                <span>{isPlaying ? "Pause" : "Replay"}</span>
              </button>
              <input
                type="range"
                min={0}
                max={periods.length - 1}
                value={activePeriodIdx ?? periods.length - 1}
                aria-label="Corridor timeline month"
                onChange={(e) => {
                  setIsPlaying(false);
                  setActivePeriodIdx(Number(e.target.value));
                }}
                className="h-1 w-20 accent-[#0D9488]"
              />
              {activePeriodIdx !== null ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setActivePeriodIdx(null);
                  }}
                  title="Return to live state"
                  className="text-slate-400 hover:text-slate-100"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              ) : null}
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => setIsScanning((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
              isScanning
                ? "border-[#0D9488]/40 bg-[#0D9488]/10 text-[#14B8A6] shadow-sm"
                : "border-slate-800 bg-slate-900/80 text-slate-300 hover:bg-slate-800/80"
            }`}
          >
            <Radio className={`h-3.5 w-3.5 ${isScanning ? "animate-rail-pulse text-[#14B8A6]" : "text-slate-400"}`} />
            <span>{isScanning ? "Stop Corridor Scan" : "Scan Corridor"}</span>
          </button>
        </div>
      </div>
      {trackKeys.map((track) => {
        const list = [...byTrack[track]].sort((a, b) => a.start_chainage_m - b.start_chainage_m);
        return (
          <div
            key={track}
            className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 shadow-inner"
          >
            <div className="mb-2 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 items-center rounded bg-slate-900 px-2 font-mono text-[11px] font-semibold text-white">
                  TRACK {track}
                </span>
                <span className="text-[11px] text-slate-400">
                  {list.length} × 100 m blocks
                </span>
              </div>
              <span className="font-mono text-[11px] font-medium tabular-nums text-slate-400">
                {list[0]?.start_chainage_m.toFixed(0)} m ━━ {list[list.length - 1]?.end_chainage_m.toFixed(0)} m
              </span>
            </div>

            {/* Dual-rail schematic wrapper */}
            <div className="relative overflow-hidden py-1">
              {isScanning ? (
                <div
                  aria-hidden="true"
                  className="animate-lidar-x pointer-events-none absolute inset-y-0 z-20 w-14 -skew-x-6 bg-gradient-to-r from-transparent via-[#0D9488]/25 to-transparent"
                >
                  <div className="mx-auto h-full w-0.5 bg-[#0D9488] shadow-[0_0_12px_#0D9488]" />
                </div>
              ) : null}
              {/* Top & bottom sleeper rail lines */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 border-y-2 border-dashed border-slate-700 py-3"
              />
              <div className="relative z-10 grid grid-cols-4 gap-1.5 sm:grid-cols-6 md:grid-cols-12">
                {list.map((seg) => {
                  const isSelected = selectedSegmentId === seg.segment_id || hoveredSegmentId === seg.segment_id;
                  const isLidarHit = isScanning && Math.round(seg.start_chainage_m) === lidarChainage;
                  const st = CELL_STYLES[seg.effective_grade] || CELL_STYLES.Normal;
                  const awaiting = seg.verification_status === "awaiting_review";
                  const vision = visionBySegment?.[seg.segment_code];
                  const isDimmed =
                    Boolean(highlightedGrades && highlightedGrades.length > 0) &&
                    !highlightedGrades!.includes(seg.effective_grade);
                  const pctFill = Math.min(
                    100,
                    Math.max(8, ((seg.observed_longitudinal_mm ?? 0) / 28) * 100)
                  );
                  return (
                    <button
                      key={seg.segment_id}
                      type="button"
                      onMouseEnter={() => {
                        setHoveredSeg(seg);
                        onHover?.(seg.segment_id);
                      }}
                      onMouseLeave={() => {
                        setHoveredSeg(null);
                        onHover?.(null);
                      }}
                      onClick={() => onSelect(seg.segment_id)}
                      title={`${seg.segment_code} (${seg.start_chainage_m}–${seg.end_chainage_m}m) • ${seg.effective_grade} • ${formatMm(seg.observed_longitudinal_mm)}${vision ? ` • Vision: ${vision.overall_condition} (${vision.detections_count} defects)` : ""}`}
                      className={`group relative overflow-hidden rounded-lg border px-2 py-2 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-teal-500 ${st.bg} ${
                        isSelected || isLidarHit
                          ? "ring-2 ring-teal-400 ring-offset-2 -translate-y-0.5 shadow-md"
                          : ""
                      } ${isDimmed ? "opacity-30 scale-[0.98]" : ""}`}
                    >
                      <div className="flex items-center justify-between gap-1 font-mono text-[10px] font-semibold tabular-nums">
                        <span>{seg.start_chainage_m.toFixed(0)}m</span>
                        <span className="inline-flex items-center gap-1">
                          {vision ? (
                            <Camera className="h-2.5 w-2.5 opacity-90" aria-label="Linked Vision Inspection" />
                          ) : null}
                          {awaiting && seg.effective_grade === "High" ? (
                            <span
                              className="h-2 w-2 rounded-full bg-white animate-rail-pulse"
                              title="High awaiting review"
                            />
                          ) : (
                            <span className="opacity-85">{seg.effective_grade.slice(0, 3).toUpperCase()}</span>
                          )}
                        </span>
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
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
          <span className="hidden items-center gap-1 text-slate-400 sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-red-600 animate-rail-pulse" /> Pulse = High awaiting review
          </span>
        </div>

        {activePreview ? (
          <div className="liquid-glass-dark animate-fade-up flex flex-wrap items-center gap-3 rounded-xl px-3 py-1.5 text-[11px] text-slate-100 shadow-md">
            <span className="font-mono font-semibold text-teal-300">{activePreview.segment_code}</span>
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
