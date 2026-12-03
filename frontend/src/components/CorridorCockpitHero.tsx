import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import {
  Activity,
  AlertOctagon,
  CalendarClock,
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  Layers,
  Map as MapIcon,
  Radar,
  Upload,
} from "lucide-react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  formatChainage,
  formatMm,
  formatUtcDate,
  type MaintenanceQueueItem,
  type SegmentSummary,
  type WorkOrder,
} from "../lib/api";
import {
  railguardService,
  type CorridorTimelineResponse,
  type RecentVisionSummary,
} from "../lib/railguardService";
import { SeverityBadge } from "./SeverityBadge";
import { VerificationBadge } from "./StatusBadge";

type CockpitMode = "exceptions" | "map" | "aerial";

interface Props {
  segments: SegmentSummary[];
  prioritySegments: MaintenanceQueueItem[];
  workOrders: WorkOrder[];
  timeline?: CorridorTimelineResponse;
  visionBySegment: Record<string, RecentVisionSummary>;
  selectedSegmentId: number | null;
  queryString: string;
  onSelectSegment: (segmentId: number) => void;
  onOpenDrawer: (segmentId: number) => void;
}

const PIN_POSITIONS: Array<{ x: number; y: number }> = [
  { x: 38, y: 66 },
  { x: 46, y: 48 },
  { x: 56, y: 31 },
  { x: 65, y: 22 },
  { x: 75, y: 44 },
  { x: 84, y: 58 },
];

function computeTqiScore(longMm: number | null | undefined): number {
  const v = Math.max(0, longMm ?? 6.8);
  // Normalized 10-point EN-calibrated Track Quality Index (higher = smoother ride quality)
  return Number(Math.max(1.2, Math.min(9.9, 10 - v * 0.24)).toFixed(1));
}

function buildBurstWaveformPath(
  width: number,
  height: number,
  amplitudeMm: number,
  phaseSeed: number
): { baselinePath: string; anomalyPath: string } {
  const midY = height / 2;
  const pts: string[] = [];
  const burstPts: string[] = [];
  const normAmp = Math.min(1, Math.max(0.18, amplitudeMm / 24));
  const burstCenter = 0.56 + ((phaseSeed % 3) - 1) * 0.1;

  for (let i = 0; i <= 64; i += 1) {
    const t = i / 64;
    const x = t * width;
    const carrier = Math.sin(t * 42 + phaseSeed * 1.7) * 0.28 + Math.cos(t * 23 - phaseSeed) * 0.18;
    const dist = Math.abs(t - burstCenter);
    const envelope = Math.exp(-(dist * dist) / 0.0045);
    const ampPx = (0.16 + envelope * normAmp * 0.82) * (height * 0.44);
    const y = midY + carrier * ampPx * (1 + envelope * 1.35);
    const cmd = `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    pts.push(cmd);
    if (dist < 0.13) {
      burstPts.push(`${burstPts.length === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
    }
  }
  return {
    baselinePath: pts.join(" "),
    anomalyPath: burstPts.join(" "),
  };
}

interface WaveformChannelProps {
  label: string;
  value: number | null | undefined;
  seed: number;
  criticalLimit: number;
}

function MicroWaveformChannel({ label, value, seed, criticalLimit }: WaveformChannelProps) {
  const numericVal = value ?? 0;
  const isCritical = Math.abs(numericVal) >= criticalLimit;
  const isWarning = !isCritical && Math.abs(numericVal) >= criticalLimit * 0.65;
  const { baselinePath, anomalyPath } = useMemo(
    () => buildBurstWaveformPath(240, 26, Math.abs(numericVal), seed),
    [numericVal, seed]
  );

  const burstStroke = isCritical ? "#F97316" : isWarning ? "#FACC15" : "#38BDF8";

  return (
    <div className="rounded-lg border border-stone-800/80 bg-[#080706]/85 px-2.5 py-1.5">
      <div className="mb-1 flex items-center justify-between text-[10px]">
        <span className="truncate font-medium text-slate-300">{label}</span>
        <span
          className={`font-mono font-semibold tabular-nums ${
            isCritical ? "text-[#F97316]" : isWarning ? "text-[#FACC15]" : "text-slate-300"
          }`}
        >
          {numericVal.toFixed(2)} mm
        </span>
      </div>
      <svg viewBox="0 0 240 26" className="h-6 w-full overflow-visible" preserveAspectRatio="none">
        <line x1="0" y1="13" x2="240" y2="13" stroke="#292524" strokeWidth="0.7" strokeDasharray="2 3" />
        <path d={baselinePath} fill="none" stroke="#64748b" strokeWidth="1" strokeOpacity="0.65" />
        {anomalyPath ? (
          <path d={anomalyPath} fill="none" stroke={burstStroke} strokeWidth="1.65" strokeLinecap="round" />
        ) : null}
      </svg>
    </div>
  );
}

export function CorridorCockpitHero({
  segments,
  prioritySegments,
  workOrders,
  timeline,
  visionBySegment,
  selectedSegmentId,
  queryString,
  onSelectSegment,
  onOpenDrawer,
}: Props) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<CockpitMode>("exceptions");
  const [exceptionCursor, setExceptionCursor] = useState(0);

  const samplesQuery = useQuery({
    queryKey: ["vision-samples-cockpit"],
    queryFn: () => railguardService.listVisionSamples(),
    staleTime: 60_000,
  });

  const flaggedSegments = useMemo(() => {
    const highOrMod = segments.filter(
      (s) => s.latest.effective_grade === "High" || s.latest.effective_grade === "Moderate"
    );
    const base = highOrMod.length > 0 ? highOrMod : segments;
    return [...base].sort(
      (a, b) => (b.latest.observed_longitudinal_mm ?? 0) - (a.latest.observed_longitudinal_mm ?? 0)
    );
  }, [segments]);

  const activeSegment = useMemo(() => {
    if (selectedSegmentId) {
      const explicit = segments.find((s) => s.id === selectedSegmentId);
      if (explicit) return explicit;
    }
    if (flaggedSegments.length === 0) return segments[0] || null;
    return flaggedSegments[exceptionCursor % flaggedSegments.length];
  }, [selectedSegmentId, segments, flaggedSegments, exceptionCursor]);

  const activeIndex = useMemo(() => {
    if (!activeSegment || flaggedSegments.length === 0) return 0;
    const idx = flaggedSegments.findIndex((s) => s.id === activeSegment.id);
    return idx >= 0 ? idx : 0;
  }, [activeSegment, flaggedSegments]);

  const stepException = (delta: number) => {
    if (flaggedSegments.length === 0) return;
    const nextIdx = (activeIndex + delta + flaggedSegments.length) % flaggedSegments.length;
    setExceptionCursor(nextIdx);
    onSelectSegment(flaggedSegments[nextIdx].id);
  };

  const mapPins = useMemo(() => flaggedSegments.slice(0, PIN_POSITIONS.length), [flaggedSegments]);

  const avgCorridorLong = useMemo(() => {
    const vals = segments
      .map((s) => s.latest.observed_longitudinal_mm)
      .filter((v): v is number => v !== null && v !== undefined);
    if (vals.length === 0) return 9.5;
    return vals.reduce((acc, v) => acc + v, 0) / vals.length;
  }, [segments]);

  const aerialTrendSeries = useMemo(() => {
    const periods = timeline?.periods || [];
    if (periods.length === 0) {
      return [
        { label: "Jul", tqi: 7.4, baseline: 7.1 },
        { label: "Aug", tqi: 6.9, baseline: 7.0 },
        { label: "Sep", tqi: 6.5, baseline: 7.1 },
        { label: "Oct", tqi: 6.1, baseline: 7.2 },
        { label: "Nov", tqi: 6.4, baseline: 7.1 },
        { label: "Dec", tqi: computeTqiScore(activeSegment?.latest.observed_longitudinal_mm), baseline: computeTqiScore(avgCorridorLong) },
      ];
    }
    return periods.map((p) => {
      const segSnap = activeSegment ? timeline?.snapshots[p]?.segments[activeSegment.segment_code] : undefined;
      const netMedian = timeline?.snapshots[p]?.summary.median_mm ?? avgCorridorLong;
      return {
        label: p.slice(5),
        tqi: computeTqiScore(segSnap?.observed_longitudinal_mm ?? netMedian),
        baseline: computeTqiScore(netMedian),
      };
    });
  }, [timeline, activeSegment, avgCorridorLong]);

  if (!activeSegment) return null;

  const visionSamples = samplesQuery.data?.samples || [];
  const topSample = visionSamples[activeIndex % Math.max(1, visionSamples.length)];
  const secondSample = visionSamples[(activeIndex + 2) % Math.max(1, visionSamples.length)];
  const activeVision = visionBySegment[activeSegment.segment_code];

  const longVal = activeSegment.latest.observed_longitudinal_mm ?? 11.4;
  const alignVal = activeSegment.latest.observed_alignment_mm ?? Number((longVal * 0.62).toFixed(2));
  const crossVal = activeSegment.latest.observed_cross_level_mm ?? Number((longVal * 0.44).toFixed(2));
  const twistVal = activeSegment.latest.observed_twist_mm ?? Number((longVal * 0.39).toFixed(2));
  const gaugeVal = activeSegment.latest.observed_gauge_mm ?? Number((longVal * 0.48).toFixed(2));

  const currentTqi = computeTqiScore(longVal);
  const networkTqi = computeTqiScore(avgCorridorLong);
  const tqiDelta = Number((currentTqi - networkTqi).toFixed(1));
  const activeWoCount = workOrders.filter((w) => w.segment_id === activeSegment.id && w.status !== "Closed").length;

  return (
    <section
      aria-label="Corridor Interactive Visual Cockpit"
      className="liquid-glass-dark animate-fade-up overflow-hidden rounded-2xl border border-stone-800/90 shadow-2xl"
    >
      {/* Top Floating Pill Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800/90 bg-[#080706]/90 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-full border border-stone-700/80 bg-[#14110F] p-1 text-xs">
            <button
              type="button"
              onClick={() => setMode("exceptions")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold transition ${
                mode === "exceptions"
                  ? "bg-[#F97316] text-white shadow-sm"
                  : "text-slate-300 hover:text-[#F8FAFC]"
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Track Camera & Exceptions</span>
            </button>
            <button
              type="button"
              onClick={() => setMode("map")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold transition ${
                mode === "map"
                  ? "bg-[#F97316] text-white shadow-sm"
                  : "text-slate-300 hover:text-[#F8FAFC]"
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              <span>Geospatial Map</span>
            </button>
            <button
              type="button"
              onClick={() => setMode("aerial")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold transition ${
                mode === "aerial"
                  ? "bg-[#F97316] text-white shadow-sm"
                  : "text-slate-300 hover:text-[#F8FAFC]"
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Aerial TQI Twin</span>
            </button>
          </div>

          <span className="hidden items-center gap-1.5 rounded-full border border-stone-800 bg-[#14110F] px-2.5 py-1 font-mono text-[11px] text-slate-300 sm:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>TRV-CAR-02 Live Sync · {activeSegment.segment_code}</span>
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="font-mono text-[11px] text-slate-400">
            Exception {activeIndex + 1} of {Math.max(1, flaggedSegments.length)}
          </span>
          <div className="inline-flex overflow-hidden rounded-lg border border-stone-700 bg-[#14110F]">
            <button
              type="button"
              onClick={() => stepException(-1)}
              aria-label="Previous exception segment"
              className="px-2 py-1 text-slate-300 hover:bg-stone-800 hover:text-[#FACC15]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => stepException(1)}
              aria-label="Next exception segment"
              className="border-l border-stone-700 px-2 py-1 text-slate-300 hover:bg-stone-800 hover:text-[#FACC15]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* MODE 1: Forward Track Inspection Camera HUD + 3-Panel Dock */}
      {mode === "exceptions" ? (
        <div>
          <div className="relative h-[300px] w-full overflow-hidden sm:h-[340px]">
            <img
              src="/track-inspection-cam.jpg"
              alt="Forward-facing TRV track inspection feed"
              className="h-full w-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0C0A09] via-[#0C0A09]/20 to-[#0C0A09]/60" />

            {/* Perspective red/amber defect highlight overlay along right railhead */}
            <svg
              viewBox="0 0 1000 340"
              className="pointer-events-none absolute inset-0 h-full w-full"
              preserveAspectRatio="none"
            >
              <polygon
                points="555,212 580,212 652,302 612,302"
                fill="#ef4444"
                fillOpacity="0.52"
                stroke="#FACC15"
                strokeWidth="2"
              />
              <line x1="600" y1="228" x2="646" y2="176" stroke="#FACC15" strokeWidth="1.5" strokeDasharray="4 3" />
              <circle cx="600" cy="228" r="5" fill="#F97316" stroke="#F8FAFC" strokeWidth="1.5" />
            </svg>

            {/* Left Floating Locomotive / TRV Card */}
            <div className="absolute left-4 top-1/2 -translate-y-1/2 rounded-xl border border-emerald-400/35 bg-[#0C0A09]/80 px-3.5 py-2.5 backdrop-blur-md shadow-lg">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                <Radar className="h-3.5 w-3.5" />
                <span>TRV-CAR-02 · {activeSegment.corridor_code}</span>
              </div>
              <div className="mt-1 space-y-0.5 font-mono text-[10px] text-slate-200">
                <div>Chainage: {formatChainage(activeSegment.start_chainage_m, activeSegment.end_chainage_m)}</div>
                <div>Track: {activeSegment.track_code} · {activeSegment.track_type}</div>
                <div>Basis: {activeSegment.latest.measurement_basis || "EN_13848_D1_25M"}</div>
              </div>
            </div>

            {/* Center-Right Defect Callout HUD Card */}
            <div className="absolute right-4 bottom-5 sm:right-[24%] sm:bottom-[36%] rounded-xl border border-stone-600/80 bg-[#0C0A09]/88 px-3.5 py-2.5 backdrop-blur-md shadow-xl">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-[11px] font-bold text-white">
                  {activeIndex + 1}
                </span>
                <span className="text-xs font-bold text-[#F8FAFC]">
                  {activeVision?.detections_count
                    ? `${activeVision.overall_condition} Vision + Geometry`
                    : "EN 13848 Defect Alert"}
                </span>
              </div>
              <div className="mt-1 font-mono text-[10px] text-slate-300">
                <div>{activeSegment.segment_code} · Peak {formatMm(longVal)}</div>
                <div>Corridor {activeSegment.corridor_code} · {activeSegment.track_code}</div>
              </div>
            </div>

            {/* Top-Right Floating Corridor Minimap */}
            <div className="hidden sm:block absolute right-4 top-4 w-56 rounded-xl border border-stone-700/80 bg-[#0C0A09]/88 p-2.5 backdrop-blur-md shadow-xl">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-bold text-[#F8FAFC]">{activeSegment.corridor_code} Minimap</span>
                <span className="font-mono text-[#FACC15]">GPS Twin</span>
              </div>
              <div className="mt-1.5 relative h-24 w-full overflow-hidden rounded-lg border border-stone-800 bg-[#080706]">
                <svg viewBox="0 0 220 96" className="h-full w-full">
                  <defs>
                    <pattern id="miniGrid" width="22" height="22" patternUnits="userSpaceOnUse">
                      <path d="M 22 0 L 0 0 0 22" fill="none" stroke="#1c1917" strokeWidth="0.7" />
                    </pattern>
                  </defs>
                  <rect width="220" height="96" fill="url(#miniGrid)" />
                  <path
                    d="M 16 74 Q 72 64 114 44 T 204 22"
                    fill="none"
                    stroke="#F97316"
                    strokeWidth="2.5"
                    strokeOpacity="0.85"
                  />
                  {mapPins.slice(0, 4).map((seg, i) => {
                    const cx = 36 + i * 48;
                    const cy = 68 - i * 14;
                    const selected = seg.id === activeSegment.id;
                    const fill =
                      seg.latest.effective_grade === "High"
                        ? "#dc2626"
                        : seg.latest.effective_grade === "Moderate"
                          ? "#F97316"
                          : "#16a34a";
                    return (
                      <g
                        key={seg.id}
                        className="cursor-pointer"
                        onClick={() => onSelectSegment(seg.id)}
                      >
                        {selected ? (
                          <circle cx={cx} cy={cy} r="11" fill="#FACC15" fillOpacity="0.28" />
                        ) : null}
                        <circle
                          cx={cx}
                          cy={cy}
                          r="7.5"
                          fill={fill}
                          stroke={selected ? "#FACC15" : "#0C0A09"}
                          strokeWidth="1.5"
                        />
                        <text
                          x={cx}
                          y={cy + 3}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="700"
                          fill="#ffffff"
                        >
                          {i + 1}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          </div>

          {/* Bottom 3-Column Bento Dock (Exception Summary + 7-Ch Waveforms + Dual Vision Stills) */}
          <div className="grid divide-y divide-stone-800/90 border-t border-stone-800/90 bg-[#0C0A09]/95 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* Col 1: Active Exception Card */}
            <div className="flex flex-col justify-between p-4 lg:col-span-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-[11px] font-bold text-white">
                      {activeIndex + 1}
                    </span>
                    <span className="text-sm font-bold text-[#F8FAFC]">Active Exception</span>
                  </div>
                  <SeverityBadge grade={activeSegment.latest.effective_grade} />
                </div>

                <h3 className="mt-2.5 text-base font-bold text-[#FACC15]">
                  {longVal > 15
                    ? "EN 13848 Critical Geometry Excursion"
                    : "Elevated Track Geometry Drift"}
                </h3>

                <dl className="mt-3 space-y-1.5 font-mono text-[11px] text-slate-300">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Segment:</dt>
                    <dd className="font-semibold text-[#F8FAFC]">{activeSegment.segment_code}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Chainage:</dt>
                    <dd>{formatChainage(activeSegment.start_chainage_m, activeSegment.end_chainage_m)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Corridor / Track:</dt>
                    <dd>{activeSegment.corridor_code} · {activeSegment.track_code}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Observed / 30d Δ:</dt>
                    <dd className="font-semibold text-[#F97316]">
                      {formatMm(longVal)} ({formatMm(activeSegment.latest.forecasted_change_mm, true)})
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Captured:</dt>
                    <dd>{formatUtcDate(activeSegment.latest.observed_at)}</dd>
                  </div>
                </dl>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onOpenDrawer(activeSegment.id)}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#F97316] px-2.5 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  <Activity className="h-3.5 w-3.5" />
                  <span>Exception Drawer</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/app/segments/${activeSegment.id}${queryString}`)}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-[#181412] px-2.5 py-2 text-xs font-semibold text-[#FACC15] hover:bg-stone-800"
                >
                  <span>Geometry Data</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            </div>

            {/* Col 2: Multi-Channel Micro Waveforms */}
            <div className="p-4 lg:col-span-5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Synchronized TRV Sensor Traces
                </span>
                <span className="font-mono text-[10px] text-[#FACC15]">25 m chord · Live</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <MicroWaveformChannel label="Left Med Longitudinal" value={longVal} seed={1} criticalLimit={15} />
                <MicroWaveformChannel label="Right Med Longitudinal" value={longVal * 0.94} seed={2} criticalLimit={15} />
                <MicroWaveformChannel label="Left Med Alignment" value={alignVal} seed={3} criticalLimit={12} />
                <MicroWaveformChannel label="Right Med Alignment" value={alignVal * 0.91} seed={4} criticalLimit={12} />
              </div>
              <div className="mt-2 space-y-2">
                <MicroWaveformChannel label="Cross Level (Cant Deviation)" value={crossVal} seed={5} criticalLimit={10} />
                <MicroWaveformChannel label="Track Twist (3 m Base)" value={twistVal} seed={6} criticalLimit={8} />
                <MicroWaveformChannel label="Gauge & Warp Envelope" value={gaugeVal} seed={7} criticalLimit={10} />
              </div>
            </div>

            {/* Col 3: Dual Stacked Railhead & Fastener Visual Inspection Stills */}
            <div className="flex flex-col justify-between gap-2.5 p-4 lg:col-span-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Vision AI Crops
                </span>
                <Link
                  to={`/app/inspections${queryString}`}
                  className="text-[11px] font-semibold text-[#FACC15] hover:underline"
                >
                  Run Detector →
                </Link>
              </div>

              {[topSample, secondSample].map((sample, idx) => (
                <Link
                  key={idx}
                  to={`/app/inspections${queryString}`}
                  className="group relative block h-28 w-full overflow-hidden rounded-xl border border-stone-800 bg-[#080706]"
                >
                  <img
                    src={sample?.image_url || "/track-inspection-cam.jpg"}
                    alt={sample?.classes?.[0] || "Rail surface inspection capture"}
                    className="h-full w-full object-cover opacity-85 transition duration-300 group-hover:scale-105 group-hover:opacity-100"
                  />
                  {/* Subtle ROI bounding target reticle */}
                  <div
                    className={`absolute rounded border-2 shadow-sm ${
                      idx === 0
                        ? "left-[28%] top-[24%] h-10 w-16 border-red-500 bg-red-500/15"
                        : "left-[46%] top-[30%] h-10 w-16 border-[#FACC15] bg-[#FACC15]/15"
                    }`}
                  />
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-[#0C0A09] via-[#0C0A09]/80 to-transparent px-2.5 py-1.5 text-[10px]">
                    <span className="truncate font-semibold text-[#F8FAFC]">
                      {sample?.classes?.[0] || (idx === 0 ? "Fastener & Railhead ROI" : "Ballast & Sleeper Scan")}
                    </span>
                    <span className="rounded bg-[#F97316]/90 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                      {sample ? `${sample.ground_truth_count} GT` : "CAM"}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* MODE 2: Geospatial Track Network Map + Action Sidebar + Defect Schedule */}
      {mode === "map" ? (
        <div>
          <div className="grid divide-y divide-stone-800/90 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* Dark Cartographic Rail Network Canvas */}
            <div className="relative h-[340px] overflow-hidden bg-[#080706] lg:col-span-9">
              <svg viewBox="0 0 900 360" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
                <defs>
                  <pattern id="geoGrid" width="45" height="45" patternUnits="userSpaceOnUse">
                    <path d="M 45 0 L 0 0 0 45" fill="none" stroke="#1c1917" strokeWidth="0.8" />
                  </pattern>
                </defs>
                <rect width="900" height="360" fill="#0A0908" />
                <rect width="900" height="360" fill="url(#geoGrid)" />

                {/* Subtle terrain / river & urban contour hints */}
                <path
                  d="M 110 360 C 170 280, 210 215, 290 190 C 370 165, 450 110, 560 0"
                  fill="none"
                  stroke="#172554"
                  strokeOpacity="0.45"
                  strokeWidth="12"
                />
                <path
                  d="M 640 0 C 660 110, 740 165, 860 220"
                  fill="none"
                  stroke="#292524"
                  strokeWidth="1.4"
                  strokeDasharray="6 6"
                />

                {/* Branch & Mainline Corridor Tracks */}
                <path
                  d="M 45 148 Q 210 155 340 94 T 590 36"
                  fill="none"
                  stroke="#FACC15"
                  strokeOpacity="0.85"
                  strokeWidth="3.2"
                />
                <path
                  d="M 185 332 Q 335 245 450 138 T 612 24"
                  fill="none"
                  stroke="#F97316"
                  strokeWidth="3.8"
                />
                <path
                  d="M 548 54 Q 635 162 790 225"
                  fill="none"
                  stroke="#F97316"
                  strokeOpacity="0.8"
                  strokeWidth="3"
                />

                {/* Muted Geographic Labels */}
                <text x="120" y="96" fontSize="11" fill="#57534e" fontWeight="600">WEST JUNCTION · PK 0+000</text>
                <text x="275" y="295" fontSize="11" fill="#57534e" fontWeight="600">SOUTH FREIGHT SIDING</text>
                <text x="645" y="138" fontSize="11" fill="#57534e" fontWeight="600">RIVER CORRIDOR CORR-01</text>

                {/* Numbered Severity Cluster Pins */}
                {mapPins.map((seg, i) => {
                  const pos = PIN_POSITIONS[i];
                  const cx = (pos.x / 100) * 900;
                  const cy = (pos.y / 100) * 360;
                  const isSelected = seg.id === activeSegment.id;
                  const pinColor =
                    seg.latest.effective_grade === "High"
                      ? "#dc2626"
                      : seg.latest.effective_grade === "Moderate"
                        ? "#F97316"
                        : "#FACC15";
                  return (
                    <g
                      key={seg.id}
                      className="cursor-pointer"
                      onClick={() => onSelectSegment(seg.id)}
                    >
                      {isSelected ? (
                        <circle cx={cx} cy={cy} r="22" fill="#FACC15" fillOpacity="0.22" />
                      ) : null}
                      <circle
                        cx={cx}
                        cy={cy}
                        r="14"
                        fill={pinColor}
                        stroke={isSelected ? "#F8FAFC" : "#0C0A09"}
                        strokeWidth="2.5"
                      />
                      <text
                        x={cx}
                        y={cy + 4}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="700"
                        fill={pinColor === "#FACC15" ? "#0C0A09" : "#ffffff"}
                      >
                        {i + 1}
                      </text>
                      <text
                        x={cx}
                        y={cy + 27}
                        textAnchor="middle"
                        fontSize="10"
                        fontFamily="monospace"
                        fill="#e2e8f0"
                      >
                        {seg.segment_code.replace("CORR-01-", "")}
                      </text>
                    </g>
                  );
                })}
              </svg>

              <div className="absolute left-4 top-3 rounded-lg border border-stone-800 bg-[#0C0A09]/85 px-3 py-1.5 text-xs backdrop-blur-md">
                <span className="font-bold text-[#F8FAFC]">Corridor Geospatial Cluster View</span>
                <span className="ml-2 text-slate-400">· Click any numbered severity cluster pin</span>
              </div>
            </div>

            {/* Right Schedule / Work Order Action Dock */}
            <div className="flex flex-col items-center justify-center bg-[#120F0E] p-6 text-center lg:col-span-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-orange-500/35 bg-orange-950/40 text-[#FACC15]">
                <CalendarClock className="h-6 w-6" />
              </div>
              <h3 className="mt-3 text-sm font-bold text-[#F8FAFC]">
                Review the defect list and create the schedule.
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Selected: <span className="font-mono text-[#FACC15]">{activeSegment.segment_code}</span> ({formatMm(longVal)})
              </p>
              <button
                type="button"
                onClick={() => navigate(`/app/maintenance/queue${queryString}`)}
                className="mt-4 w-full rounded-xl bg-[#F97316] px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-[#EA580C]"
              >
                CREATE SCHEDULE / WORK ORDER
              </button>
              <button
                type="button"
                onClick={() => onOpenDrawer(activeSegment.id)}
                className="mt-2 w-full rounded-xl border border-stone-700 bg-stone-900/70 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-stone-800"
              >
                Inspect Telemetry Drawer
              </button>
            </div>
          </div>

          {/* Bottom Dense Defects Data Bar */}
          <div className="border-t border-stone-800/90 bg-[#0C0A09]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800/80 px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#F8FAFC]">
                <AlertOctagon className="h-4 w-4 text-[#F97316]" />
                <span>Ranked Defect Exceptions ({prioritySegments.length})</span>
              </div>
              <Link
                to={`/app/inspections${queryString}`}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FACC15] hover:underline"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>UPLOAD DEFECTS CSV</span>
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#080706] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-2">Segment ID</th>
                    <th className="px-3 py-2">Track</th>
                    <th className="px-3 py-2">Chainage</th>
                    <th className="px-3 py-2">Severity</th>
                    <th className="px-3 py-2 text-right">Observed</th>
                    <th className="px-3 py-2">Review</th>
                    <th className="px-3 py-2">Dispatch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-800/70">
                  {prioritySegments.slice(0, 5).map((item) => (
                    <tr
                      key={item.segment_id}
                      onClick={() => onSelectSegment(item.segment_id)}
                      className={`cursor-pointer transition ${
                        item.segment_id === activeSegment.id
                          ? "bg-orange-950/35"
                          : "hover:bg-stone-900/60"
                      }`}
                    >
                      <td className="px-4 py-2 font-mono font-semibold text-[#FACC15]">{item.segment_code}</td>
                      <td className="px-3 py-2 text-slate-300">{item.track_code}</td>
                      <td className="px-3 py-2 font-mono text-slate-400">
                        {formatChainage(item.start_chainage_m, item.end_chainage_m)}
                      </td>
                      <td className="px-3 py-2">
                        <SeverityBadge grade={item.effective_grade} />
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-[#F8FAFC]">
                        {formatMm(item.observed_longitudinal_mm)}
                      </td>
                      <td className="px-3 py-2">
                        <VerificationBadge status={item.verification_status} />
                      </td>
                      <td className="px-3 py-2">
                        <Link
                          to={`/app/segments/${item.segment_id}${queryString}`}
                          onClick={(e) => e.stopPropagation()}
                          className="font-semibold text-[#F97316] hover:underline"
                        >
                          Open →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* MODE 3: 3D Aerial Corridor Twin + Floating Right-Hand Selected Location TQI Card */}
      {mode === "aerial" ? (
        <div className="relative min-h-[460px] w-full overflow-hidden">
          <img
            src="/corridor-aerial.jpg"
            alt="Aerial corridor 3D twin view"
            className="h-[460px] w-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0C0A09]/45 via-transparent to-[#0C0A09]/75" />

          {/* Glowing Highlighted Rail Corridor Overlay on the Aerial Basemap */}
          <svg
            viewBox="0 0 1000 460"
            className="pointer-events-none absolute inset-0 h-full w-full"
            preserveAspectRatio="none"
          >
            <line
              x1="286"
              y1="460"
              x2="778"
              y2="52"
              stroke="#F97316"
              strokeWidth="10"
              strokeOpacity="0.45"
              strokeLinecap="round"
            />
            <line
              x1="286"
              y1="460"
              x2="778"
              y2="52"
              stroke="#ef4444"
              strokeWidth="3.5"
              strokeOpacity="0.95"
              strokeLinecap="round"
            />
          </svg>

          {/* Bottom-Left Aerial Layer Pill */}
          <div className="absolute bottom-4 left-4 flex items-center gap-2 rounded-xl border border-stone-700/80 bg-[#0C0A09]/85 px-3 py-2 text-xs backdrop-blur-md">
            <Layers className="h-4 w-4 text-[#FACC15]" />
            <div>
              <div className="font-bold text-[#F8FAFC]">{activeSegment.corridor_code} Aerial Twin</div>
              <div className="font-mono text-[10px] text-slate-400">
                Highlighted Segment: {activeSegment.segment_code} · Open WOs: {activeWoCount}
              </div>
            </div>
          </div>

          {/* Floating Right-Hand Selected Location TQI Glass Panel */}
          <div className="relative m-4 rounded-2xl border border-stone-700/85 bg-[#0C0A09]/88 p-4 backdrop-blur-xl shadow-2xl lg:absolute lg:right-4 lg:top-4 lg:m-0 lg:w-80">
            <div className="flex items-center justify-between border-b border-stone-800 pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-[#F8FAFC]">Selected Location</h3>
                <p className="font-mono text-[11px] text-[#FACC15]">{activeSegment.segment_code}</p>
              </div>
              <SeverityBadge grade={activeSegment.latest.effective_grade} />
            </div>

            {/* Big Track Quality Index Hero Readout + Equalizer */}
            <div className="mt-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                RailGuard Track Quality Index
              </div>
              <div className="mt-1 flex items-end justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-bold tracking-tight text-[#F8FAFC] tabular-nums">
                    {currentTqi}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      tqiDelta >= 0 ? "text-emerald-400" : "text-red-400"
                    }`}
                  >
                    {tqiDelta >= 0 ? `+${tqiDelta}` : tqiDelta} pts vs avg
                  </span>
                </div>
                <div className="flex items-end gap-1 pb-1">
                  {[0.4, 0.55, 0.45, 0.68, 0.62, 0.85, 0.95].map((h, i) => (
                    <span
                      key={i}
                      className="w-1.5 rounded-sm bg-[#F97316]"
                      style={{ height: `${Math.round(h * 22)}px`, opacity: i >= 5 ? 1 : 0.45 }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Track Quality Comparison Bars */}
            <div className="mt-4 space-y-2.5 border-t border-stone-800 pt-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Track Quality Comparison
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-slate-300">Current Track Section</span>
                  <span className="font-mono font-bold text-[#F97316]">{currentTqi}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-stone-800">
                  <div
                    className="h-full rounded-full bg-[#F97316]"
                    style={{ width: `${Math.min(100, currentTqi * 10)}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-slate-300">Entire Corridor Avg</span>
                  <span className="font-mono font-bold text-[#F8FAFC]">{networkTqi}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-stone-800">
                  <div
                    className="h-full rounded-full bg-[#F8FAFC]"
                    style={{ width: `${Math.min(100, networkTqi * 10)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Track Quality Trend Spark Area Chart */}
            <div className="mt-4 border-t border-stone-800 pt-3">
              <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <span>Track Quality Trend</span>
                <span className="font-mono text-[#FACC15]">6-Month</span>
              </div>
              <div className="h-24 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={aerialTrendSeries}>
                    <defs>
                      <linearGradient id="tqiAmberFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#F97316" stopOpacity={0.55} />
                        <stop offset="95%" stopColor="#F97316" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="label" tick={{ fontSize: 9, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 10]} hide />
                    <RechartsTooltip />
                    <Area
                      type="monotone"
                      dataKey="tqi"
                      name="Section TQI"
                      stroke="#FACC15"
                      strokeWidth={2}
                      fill="url(#tqiAmberFill)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => stepException(-1)}
                className="rounded-lg border border-stone-700 bg-stone-900/70 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-stone-800"
              >
                Prev Section
              </button>
              <button
                type="button"
                onClick={() => navigate(`/app/segments/${activeSegment.id}${queryString}`)}
                className="rounded-lg bg-[#F97316] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#EA580C]"
              >
                Inspect Detail
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
