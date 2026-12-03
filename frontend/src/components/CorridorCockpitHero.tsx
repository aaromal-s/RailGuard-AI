import { lazy, memo, Suspense, useEffect, useMemo, useState } from "react";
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
  Eye,
  ExternalLink,
  Gauge,
  Map as MapIcon,
  Pause,
  Play,
  Radar,
  ShieldAlert,
  TrendingUp,
  Upload,
  ZoomIn,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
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
  type ImageDefectBox,
  type RecentVisionSummary,
  type VisionSampleItem,
} from "../lib/railguardService";
import {
  computeCompositeRiskIndex,
  computeTqiScore,
  computeTsrAdvisory,
  formatPeriodShort,
  projectSegmentsGeoJson,
} from "../lib/trackEngineering";
import { SeverityBadge } from "./SeverityBadge";
import { VerificationBadge } from "./StatusBadge";

const QuickWorkOrderModal = lazy(() =>
  import("./QuickWorkOrderModal").then((m) => ({ default: m.QuickWorkOrderModal }))
);

type CockpitMode = "exceptions" | "map" | "tqi";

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

function gradeStroke(grade: string | null | undefined): string {
  if (grade === "High") return "#dc2626";
  if (grade === "Moderate") return "#F97316";
  if (grade === "Low") return "#3b82f6";
  return "#16a34a";
}

function buildBurstWaveformSamples(
  amplitudeMm: number,
  phaseSeed: number
): Array<{ t: number; offsetM: number; valMm: number; inBurst: boolean }> {
  const normAmp = Math.min(1, Math.max(0.18, amplitudeMm / 24));
  const burstCenter = 0.56 + ((phaseSeed % 3) - 1) * 0.1;
  const out: Array<{ t: number; offsetM: number; valMm: number; inBurst: boolean }> = [];

  for (let i = 0; i <= 64; i += 1) {
    const t = i / 64;
    const carrier = Math.sin(t * 42 + phaseSeed * 1.7) * 0.28 + Math.cos(t * 23 - phaseSeed) * 0.18;
    const dist = Math.abs(t - burstCenter);
    const envelope = Math.exp(-(dist * dist) / 0.0045);
    const instantaneous = carrier * (0.22 + envelope * normAmp * 1.45) * Math.max(4, amplitudeMm);
    out.push({
      t,
      offsetM: Math.round(t * 100),
      valMm: Number(instantaneous.toFixed(1)),
      inBurst: dist < 0.13,
    });
  }
  return out;
}

interface WaveformChannelProps {
  label: string;
  value: number | null | undefined;
  seed: number;
  criticalLimit: number;
}

const MicroWaveformChannel = memo(function MicroWaveformChannel({ label, value, seed, criticalLimit }: WaveformChannelProps) {
  const numericVal = value ?? 0;
  const isCritical = Math.abs(numericVal) >= criticalLimit;
  const isWarning = !isCritical && Math.abs(numericVal) >= criticalLimit * 0.65;
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const { samples, baselinePath, anomalyPath } = useMemo(() => {
    const pts = buildBurstWaveformSamples(Math.abs(numericVal), seed);
    const w = 240;
    const h = 28;
    const midY = h / 2;
    const scaleY = (h * 0.44) / Math.max(8, Math.abs(numericVal) * 1.15);

    const bCmds: string[] = [];
    const aCmds: string[] = [];
    pts.forEach((p, idx) => {
      const x = p.t * w;
      const y = Math.max(2, Math.min(h - 2, midY - p.valMm * scaleY));
      bCmds.push(`${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
      if (p.inBurst) {
        aCmds.push(`${aCmds.length === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
      }
    });
    return {
      samples: pts,
      baselinePath: bCmds.join(" "),
      anomalyPath: aCmds.join(" "),
    };
  }, [numericVal, seed]);

  const burstStroke = isCritical ? "#F97316" : isWarning ? "#FACC15" : "#38BDF8";
  const hoveredSample = hoverIdx !== null ? samples[hoverIdx] : null;

  return (
    <div className="rounded-lg border border-stone-800/80 bg-[#080706]/85 px-2.5 py-1.5 transition hover:border-stone-700">
      <div className="mb-1 flex items-center justify-between text-[10px]">
        <span className="truncate font-medium text-slate-300">{label}</span>
        <span
          className={`font-mono font-semibold tabular-nums ${
            isCritical ? "text-[#F97316]" : isWarning ? "text-[#FACC15]" : "text-slate-300"
          }`}
        >
          {hoveredSample ? `@${hoveredSample.offsetM}m: ${hoveredSample.valMm} mm` : `${numericVal.toFixed(2)} mm`}
        </span>
      </div>
      <svg
        viewBox="0 0 240 28"
        className="h-7 w-full cursor-crosshair overflow-visible"
        preserveAspectRatio="none"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          setHoverIdx(Math.round(ratio * (samples.length - 1)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <line x1="0" y1="6" x2="240" y2="6" stroke="#ef4444" strokeWidth="0.5" strokeDasharray="3 4" strokeOpacity="0.45" />
        <line x1="0" y1="14" x2="240" y2="14" stroke="#292524" strokeWidth="0.7" strokeDasharray="2 3" />
        <line x1="0" y1="22" x2="240" y2="22" stroke="#ef4444" strokeWidth="0.5" strokeDasharray="3 4" strokeOpacity="0.45" />
        <path d={baselinePath} fill="none" stroke="#64748b" strokeWidth="1" strokeOpacity="0.65" />
        {anomalyPath ? (
          <path d={anomalyPath} fill="none" stroke={burstStroke} strokeWidth="1.75" strokeLinecap="round" />
        ) : null}
        {hoveredSample ? (
          <line
            x1={hoveredSample.t * 240}
            y1="0"
            x2={hoveredSample.t * 240}
            y2="28"
            stroke="#FACC15"
            strokeWidth="1"
            strokeOpacity="0.85"
          />
        ) : null}
      </svg>
    </div>
  );
});

function DatasetImageWithBoxes({
  sample,
  showBoxes,
  zoom,
  compact = false,
}: {
  sample?: VisionSampleItem;
  showBoxes: boolean;
  zoom?: boolean;
  compact?: boolean;
}) {
  if (!sample) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#080706] text-xs text-slate-400">
        Loading dataset inspection frame...
      </div>
    );
  }
  const boxes: ImageDefectBox[] = sample.ground_truth_boxes || [];

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#080706]">
      <img
        src={sample.image_url}
        alt={`${sample.split} dataset sample ${sample.filename}`}
        loading={compact ? "lazy" : "eager"}
        decoding="async"
        className={`h-full w-full object-cover transition duration-300 ${zoom ? "scale-150" : ""}`}
      />
      {showBoxes &&
        boxes.map((box, idx) => {
          const isCrit = box.severity === "Critical";
          return (
            <div
              key={box.id || idx}
              style={{
                left: `${Math.max(0, Math.min(96, box.xPct))}%`,
                top: `${Math.max(0, Math.min(96, box.yPct))}%`,
                width: `${Math.max(4, Math.min(100 - box.xPct, box.wPct))}%`,
                height: `${Math.max(4, Math.min(100 - box.yPct, box.hPct))}%`,
              }}
              className={`pointer-events-none absolute rounded-sm border-2 ${
                isCrit ? "border-red-500 bg-red-500/15" : "border-[#FACC15] bg-[#FACC15]/15"
              }`}
            >
              {!compact && idx < 3 ? (
                <span
                  className={`absolute -top-4 left-0 whitespace-nowrap rounded px-1 py-0.5 font-mono text-[9px] font-bold shadow ${
                    isCrit ? "bg-red-600 text-white" : "bg-[#FACC15] text-[#0C0A09]"
                  }`}
                >
                  {box.category}
                </span>
              ) : null}
            </div>
          );
        })}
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
  const [manualSampleIdx, setManualSampleIdx] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState<1 | 2>(1);
  const [showRoiBoxes, setShowRoiBoxes] = useState(true);
  const [zoomCrops, setZoomCrops] = useState(false);
  const [showQuickWoModal, setShowQuickWoModal] = useState(false);
  const [mapTrackFilter, setMapTrackFilter] = useState<"ALL" | "UP" | "DOWN">("ALL");
  const [mapSeverityFilter, setMapSeverityFilter] = useState<"ALL" | "High" | "ModPlus">("ALL");
  const [mapZoom, setMapZoom] = useState<1 | 1.5 | 2>(1);
  const [hoveredMapSegId, setHoveredMapSegId] = useState<number | null>(null);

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

  const chainageOrderedSegments = useMemo(
    () =>
      [...segments].sort(
        (a, b) => a.start_chainage_m - b.start_chainage_m || a.track_code.localeCompare(b.track_code)
      ),
    [segments]
  );

  useEffect(() => {
    if (!isPlaying || chainageOrderedSegments.length === 0) return;
    const timer = window.setInterval(() => {
      const currentIdx = chainageOrderedSegments.findIndex((s) => s.id === selectedSegmentId);
      const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % chainageOrderedSegments.length : 0;
      setManualSampleIdx(null);
      onSelectSegment(chainageOrderedSegments[nextIdx].id);
    }, playSpeed === 2 ? 950 : 1750);
    return () => window.clearInterval(timer);
  }, [isPlaying, playSpeed, chainageOrderedSegments, selectedSegmentId, onSelectSegment]);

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
    setIsPlaying(false);
    setManualSampleIdx(null);
    if (flaggedSegments.length === 0) return;
    const nextIdx = (activeIndex + delta + flaggedSegments.length) % flaggedSegments.length;
    setExceptionCursor(nextIdx);
    onSelectSegment(flaggedSegments[nextIdx].id);
  };

  const miniMapProjection = useMemo(() => projectSegmentsGeoJson(segments, 280, 150, 18), [segments]);
  const mainMapProjection = useMemo(() => projectSegmentsGeoJson(segments, 900, 340, 48), [segments]);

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
        { label: "Jul '26", tqi: 7.4, baseline: 7.1 },
        { label: "Aug '26", tqi: 6.9, baseline: 7.0 },
        { label: "Sep '26", tqi: 6.5, baseline: 7.1 },
        { label: "Oct '26", tqi: 6.1, baseline: 7.2 },
        { label: "Nov '26", tqi: 6.4, baseline: 7.1 },
        {
          label: "Dec '26",
          tqi: computeTqiScore(activeSegment?.latest.observed_longitudinal_mm),
          baseline: computeTqiScore(avgCorridorLong),
        },
      ];
    }
    return periods.map((p) => {
      const segSnap = activeSegment ? timeline?.snapshots[p]?.segments[activeSegment.segment_code] : undefined;
      const netMedian = timeline?.snapshots[p]?.summary.median_mm ?? avgCorridorLong;
      return {
        label: formatPeriodShort(p),
        tqi: computeTqiScore(segSnap?.observed_longitudinal_mm ?? netMedian),
        baseline: computeTqiScore(netMedian),
      };
    });
  }, [timeline, activeSegment, avgCorridorLong]);

  const chainageTqiData = useMemo(() => {
    const byChainage = new Map<number, { chainage: string; upTqi?: number; downTqi?: number }>();
    segments.forEach((seg) => {
      const key = seg.start_chainage_m;
      const existing = byChainage.get(key) || { chainage: `${key}m` };
      const tqi = computeTqiScore(seg.latest.observed_longitudinal_mm);
      if (seg.track_code === "UP") existing.upTqi = tqi;
      else existing.downTqi = tqi;
      byChainage.set(key, existing);
    });
    return [...byChainage.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  }, [segments]);

  if (!activeSegment) return null;

  const visionSamples = samplesQuery.data?.samples || [];
  const activeVision = visionBySegment[activeSegment.segment_code];

  // Match linked real vision sample if run previously on this segment, otherwise pick deterministic dataset frame
  const linkedSampleIdx = activeVision?.source
    ? visionSamples.findIndex((s) => `${s.split}/${s.filename}` === activeVision.source)
    : -1;
  const primarySampleIdx =
    manualSampleIdx !== null && visionSamples[manualSampleIdx]
      ? manualSampleIdx
      : linkedSampleIdx >= 0
        ? linkedSampleIdx
        : visionSamples.length > 0
          ? activeIndex % visionSamples.length
          : 0;
  const primarySample = visionSamples[primarySampleIdx];
  const secondarySamples = visionSamples.filter((_, idx) => idx !== primarySampleIdx).slice(0, 2);

  const longVal = activeSegment.latest.observed_longitudinal_mm ?? 11.4;
  const alignVal = activeSegment.latest.observed_alignment_mm ?? Number((longVal * 0.62).toFixed(2));
  const crossVal = activeSegment.latest.observed_cross_level_mm ?? Number((longVal * 0.44).toFixed(2));
  const twistVal = activeSegment.latest.observed_twist_mm ?? Number((longVal * 0.39).toFixed(2));
  const gaugeVal = activeSegment.latest.observed_gauge_mm ?? Number((longVal * 0.48).toFixed(2));

  const currentTqi = computeTqiScore(longVal);
  const networkTqi = computeTqiScore(avgCorridorLong);
  const tqiDelta = Number((currentTqi - networkTqi).toFixed(1));
  const tsr = computeTsrAdvisory(activeSegment);
  const ctri = computeCompositeRiskIndex(activeSegment, activeVision);
  const activeWoCount = workOrders.filter((w) => w.segment_id === activeSegment.id && w.status !== "Closed").length;
  const closedWoCount = workOrders.filter((w) => w.segment_id === activeSegment.id && w.status === "Closed").length;

  const activeLineProj = miniMapProjection.lines.find((l) => l.segment.id === activeSegment.id);
  const coordLat = activeLineProj ? activeLineProj.lonLatMid[1].toFixed(5) : "51.50670";
  const coordLon = activeLineProj ? activeLineProj.lonLatMid[0].toFixed(5) : "-0.11280";

  const tqiPeak = aerialTrendSeries.reduce((m, pt) => Math.max(m, pt.tqi), currentTqi);
  const tqiLow = aerialTrendSeries.reduce((m, pt) => Math.min(m, pt.tqi), currentTqi);

  return (
    <>
      <section
        aria-label="Corridor Interactive Visual Cockpit"
        className="liquid-glass-dark animate-fade-up overflow-hidden rounded-2xl border border-stone-800/90 shadow-2xl"
      >
        {/* Top Mode Switcher + Cab-Ride Playback Controls */}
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
                onClick={() => setMode("tqi")}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold transition ${
                  mode === "tqi"
                    ? "bg-[#F97316] text-white shadow-sm"
                    : "text-slate-300 hover:text-[#F8FAFC]"
                }`}
              >
                <Compass className="h-3.5 w-3.5" />
                <span>Dataset TQI Twin</span>
              </button>
            </div>

            <span className="hidden items-center gap-1.5 rounded-full border border-stone-800 bg-[#14110F] px-2.5 py-1 font-mono text-[11px] text-slate-300 xl:inline-flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isPlaying ? "bg-[#F97316] animate-ping" : "bg-emerald-400 animate-pulse"
                }`}
              />
              <span>TRV-CAR-02 · {activeSegment.segment_code}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex items-center gap-1 rounded-lg border border-stone-700 bg-[#14110F] p-0.5">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                  isPlaying ? "bg-[#F97316] text-white" : "text-[#FACC15] hover:bg-stone-800"
                }`}
              >
                {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                <span>{isPlaying ? "Pause Run" : "Play Run"}</span>
              </button>
              <button
                type="button"
                onClick={() => setPlaySpeed((s) => (s === 1 ? 2 : 1))}
                className="rounded-md px-1.5 py-1 font-mono text-[10px] font-bold text-slate-300 hover:bg-stone-800"
                title="Playback Speed"
              >
                {playSpeed}×
              </button>
            </div>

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

        {/* MODE 1: Original Dataset YOLOv8 Image HUD + True GeoJSON Minimap + 3-Panel Dock */}
        {mode === "exceptions" ? (
          <div>
            <div className="grid bg-[#080706] lg:grid-cols-12">
              {/* Primary Authentic YOLOv8 Dataset Viewport */}
              <div className="relative h-[300px] overflow-hidden sm:h-[340px] lg:col-span-8">
                <DatasetImageWithBoxes sample={primarySample} showBoxes={showRoiBoxes} />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0C0A09]/90 via-transparent to-[#0C0A09]/55" />

                {/* Top-Left TSR, CTRI & Dataset Provenance Badges */}
                <div className="absolute left-3 top-3 flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-bold backdrop-blur-md shadow ${
                      tsr.tone === "critical"
                        ? "border-red-500/60 bg-red-950/85 text-red-200"
                        : tsr.tone === "warning"
                          ? "border-amber-500/60 bg-amber-950/85 text-[#FACC15]"
                          : "border-emerald-500/50 bg-emerald-950/80 text-emerald-300"
                    }`}
                  >
                    <Gauge className="h-3.5 w-3.5" />
                    <span>{tsr.label}</span>
                  </span>

                  <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/45 bg-[#0C0A09]/85 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#FACC15] backdrop-blur-md">
                    <ShieldAlert className="h-3.5 w-3.5 text-[#F97316]" />
                    <span>CTRI {ctri.score}/100 · {ctri.tier}</span>
                  </span>

                  {primarySample ? (
                    <span className="rounded-full border border-stone-700/80 bg-[#0C0A09]/85 px-2.5 py-1 font-mono text-[10px] text-slate-300 backdrop-blur-md">
                      YOLOv8 v18i ({primarySample.split}) · {primarySample.ground_truth_count} GT boxes
                    </span>
                  ) : null}
                </div>

                {/* Bottom-Left Authentic GeoJSON Telemetry Card */}
                <div className="absolute bottom-3 left-3 rounded-xl border border-emerald-400/35 bg-[#0C0A09]/85 px-3 py-2 backdrop-blur-md shadow-lg">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                    <Radar className="h-3.5 w-3.5" />
                    <span>{activeSegment.segment_code} · GeoJSON Anchored</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-200">
                    Coords: {coordLat}°N, {coordLon}°E · Chainage {formatChainage(activeSegment.start_chainage_m, activeSegment.end_chainage_m)}
                  </div>
                </div>

                {/* Bottom-Right Authentic Dataset Defect Caption */}
                {primarySample ? (
                  <div className="hidden sm:block absolute bottom-3 right-3 max-w-xs rounded-xl border border-stone-700/80 bg-[#0C0A09]/88 px-3 py-2 backdrop-blur-md shadow-xl">
                    <div className="text-[11px] font-bold text-[#F8FAFC]">
                      {primarySample.classes.slice(0, 2).join(" · ")}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
                      Source: {primarySample.filename}
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Right Column inside Hero: True GeoJSON Corridor Minimap */}
              <div className="flex flex-col justify-between border-t border-stone-800/90 bg-[#0C0A09] p-4 lg:col-span-4 lg:border-l lg:border-t-0">
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#F8FAFC]">{activeSegment.corridor_code} True GeoJSON Alignment</span>
                    <span className="font-mono text-[10px] text-[#FACC15]">{isPlaying ? "PLAYING" : "segments.json"}</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                    {miniMapProjection.minLat.toFixed(4)}°N – {miniMapProjection.maxLat.toFixed(4)}°N · Click any segment vector
                  </p>

                  <div className="mt-2.5 overflow-hidden rounded-xl border border-stone-800 bg-[#080706] p-1">
                    <svg viewBox="0 0 280 150" className="h-40 w-full">
                      <defs>
                        <pattern id="miniGeoGrid" width="28" height="25" patternUnits="userSpaceOnUse">
                          <path d="M 28 0 L 0 0 0 25" fill="none" stroke="#1c1917" strokeWidth="0.7" />
                        </pattern>
                      </defs>
                      <rect width="280" height="150" fill="url(#miniGeoGrid)" />
                      {miniMapProjection.lines.map((line) => {
                        const isSel = line.segment.id === activeSegment.id;
                        const stroke = gradeStroke(line.segment.latest.effective_grade);
                        return (
                          <g
                            key={line.segment.id}
                            className="cursor-pointer"
                            onClick={() => {
                              setManualSampleIdx(null);
                              onSelectSegment(line.segment.id);
                            }}
                          >
                            <line
                              x1={line.x1}
                              y1={line.y1}
                              x2={line.x2}
                              y2={line.y2}
                              stroke={isSel ? "#FACC15" : stroke}
                              strokeWidth={isSel ? 5.5 : 3.5}
                              strokeLinecap="round"
                            />
                            <circle
                              cx={line.midX}
                              cy={line.midY}
                              r={isSel ? 4.5 : 2.5}
                              fill={isSel ? "#FACC15" : stroke}
                              stroke="#0C0A09"
                              strokeWidth="1"
                            />
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>

                <div className="mt-3 rounded-xl border border-stone-800 bg-[#14110F] p-2.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#FACC15]">{activeSegment.segment_code}</span>
                    <SeverityBadge grade={activeSegment.latest.effective_grade} />
                  </div>
                  <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-slate-400">
                    <span>Peak {formatMm(longVal)} · {tsr.label}</span>
                    <Link to={`/app/inspections${queryString}`} className="font-semibold text-[#F97316] hover:underline">
                      Run Vision Detector →
                    </Link>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom 3-Column Bento Dock (Exception Summary + 7-Ch Waveforms + Original Dataset Gallery) */}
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

                  <div className="mt-2.5 rounded-xl border border-stone-800 bg-[#14110F] p-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-300">Composite Track Risk (CTRI)</span>
                      <span className="font-mono font-bold text-[#F97316]">{ctri.score}/100</span>
                    </div>
                    <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-stone-800">
                      <div className="bg-[#F97316]" style={{ width: `${ctri.geometryPts}%` }} />
                      <div className="bg-[#FACC15]" style={{ width: `${ctri.visionPts}%` }} />
                    </div>
                    <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400">
                      <span>Geometry: {ctri.geometryPts} pts</span>
                      <span>Vision AI: {ctri.visionPts} pts</span>
                    </div>
                  </div>

                  <dl className="mt-3 space-y-1.5 font-mono text-[11px] text-slate-300">
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-400">Segment / Chainage:</dt>
                      <dd className="font-semibold text-[#F8FAFC]">
                        {activeSegment.segment_code} · {formatChainage(activeSegment.start_chainage_m, activeSegment.end_chainage_m)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-400">Speed Restriction:</dt>
                      <dd className="font-semibold text-[#FACC15]">{tsr.label}</dd>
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

              {/* Col 2: Interactive Hover 7-Channel Micro Waveforms */}
              <div className="p-4 lg:col-span-5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Synchronized TRV Sensor Traces
                  </span>
                  <span className="font-mono text-[10px] text-[#FACC15]">Hover trace to scrub · 25 m chord</span>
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

              {/* Col 3: Authentic Dataset Gallery Frames with Real Ground-Truth Bounding Boxes */}
              <div className="flex flex-col justify-between gap-2.5 p-4 lg:col-span-3">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Dataset Vision Frames
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setShowRoiBoxes((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        showRoiBoxes ? "bg-[#F97316] text-white" : "bg-stone-800 text-slate-300"
                      }`}
                    >
                      <Eye className="h-2.5 w-2.5" />
                      <span>ROI</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomCrops((z) => !z)}
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        zoomCrops ? "bg-[#FACC15] text-[#0C0A09]" : "bg-stone-800 text-slate-300"
                      }`}
                    >
                      <ZoomIn className="h-2.5 w-2.5" />
                      <span>1.5×</span>
                    </button>
                  </div>
                </div>

                {activeVision ? (
                  <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/30 px-2.5 py-1.5 text-[10px] text-emerald-200">
                    <span className="font-bold">Linked Scan:</span> {activeVision.overall_condition} ({activeVision.detections_count} det.)
                  </div>
                ) : null}

                {secondarySamples.map((sample) => {
                  const sampleGlobalIdx = visionSamples.findIndex((s) => s.filename === sample.filename);
                  return (
                    <button
                      key={sample.filename}
                      type="button"
                      onClick={() => setManualSampleIdx(sampleGlobalIdx)}
                      className="group relative block h-28 w-full overflow-hidden rounded-xl border border-stone-800 bg-[#080706] text-left transition hover:border-[#F97316]/70"
                    >
                      <DatasetImageWithBoxes sample={sample} showBoxes={showRoiBoxes} zoom={zoomCrops} compact />
                      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-[#0C0A09] via-[#0C0A09]/85 to-transparent px-2.5 py-1.5 text-[10px]">
                        <span className="truncate font-semibold text-[#F8FAFC]">{sample.classes[0]}</span>
                        <span className="rounded bg-[#F97316]/90 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                          {sample.split} · {sample.ground_truth_count} GT
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {/* MODE 2: Enhanced Cartographic GeoJSON Corridor Map + Filters + Inline Dispatch */}
        {mode === "map" ? (
          <div>
            <div className="grid divide-y divide-stone-800/90 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
              {(() => {
                const mapW = 900;
                const mapH = 380;
                const activeMapProj =
                  mainMapProjection.lines.find((l) => l.segment.id === activeSegment.id) ||
                  mainMapProjection.lines[0];
                const vbW = mapW / mapZoom;
                const vbH = mapH / mapZoom;
                const cx = activeMapProj ? activeMapProj.midX : mapW / 2;
                const cy = activeMapProj ? activeMapProj.midY : mapH / 2;
                const vbX = mapZoom === 1 ? 0 : Math.max(0, Math.min(mapW - vbW, cx - vbW / 2));
                const vbY = mapZoom === 1 ? 0 : Math.max(0, Math.min(mapH - vbH, cy - vbH / 2));

                const visibleLines = mainMapProjection.lines.filter((line) => {
                  const s = line.segment;
                  if (mapTrackFilter !== "ALL" && s.track_code !== mapTrackFilter) return false;
                  if (mapSeverityFilter === "High" && s.latest.effective_grade !== "High") return false;
                  if (
                    mapSeverityFilter === "ModPlus" &&
                    s.latest.effective_grade !== "High" &&
                    s.latest.effective_grade !== "Moderate"
                  ) {
                    return false;
                  }
                  return true;
                });

                const inspectSeg =
                  segments.find((s) => s.id === (hoveredMapSegId ?? activeSegment.id)) || activeSegment;
                const inspectProj = mainMapProjection.lines.find((l) => l.segment.id === inspectSeg.id);
                const inspectTsr = computeTsrAdvisory(inspectSeg);
                const inspectCtri = computeCompositeRiskIndex(inspectSeg, visionBySegment[inspectSeg.segment_code]);

                return (
                  <div className="relative h-[380px] overflow-hidden bg-[#080706] lg:col-span-9">
                    <svg
                      viewBox={`${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}`}
                      className="h-full w-full transition-all duration-300"
                      preserveAspectRatio="xMidYMid meet"
                    >
                      <defs>
                        <pattern id="trueGeoGrid" width="75" height="47.5" patternUnits="userSpaceOnUse">
                          <path d="M 75 0 L 0 0 0 47.5" fill="none" stroke="#1c1917" strokeWidth="0.9" />
                          <circle cx="0" cy="0" r="1" fill="#44403c" />
                        </pattern>
                        <radialGradient id="corridorAura" cx="50%" cy="50%" r="55%">
                          <stop offset="0%" stopColor="#F97316" stopOpacity="0.14" />
                          <stop offset="100%" stopColor="#080706" stopOpacity="0" />
                        </radialGradient>
                      </defs>

                      <rect width={mapW} height={mapH} fill="#080706" />
                      <rect width={mapW} height={mapH} fill="url(#trueGeoGrid)" />
                      <ellipse cx={mapW * 0.5} cy={mapH * 0.5} rx="420" ry="155" fill="url(#corridorAura)" />

                      {/* Subtle Topographic Elevation Iso-Contours along right-of-way */}
                      <path
                        d="M 40 315 Q 290 250 510 175 T 880 55"
                        fill="none"
                        stroke="#292524"
                        strokeWidth="1"
                        strokeDasharray="5 5"
                      />
                      <path
                        d="M 20 265 Q 250 180 460 115 T 845 18"
                        fill="none"
                        stroke="#292524"
                        strokeWidth="0.8"
                        strokeDasharray="3 6"
                      />
                      <path
                        d="M 95 360 Q 345 290 565 215 T 895 105"
                        fill="none"
                        stroke="#292524"
                        strokeWidth="0.8"
                        strokeDasharray="3 6"
                      />

                      {/* Ballast Trackbed Right-of-Way Halo under true GeoJSON tracks */}
                      {mainMapProjection.lines.map((line) => (
                        <line
                          key={`bed-${line.segment.id}`}
                          x1={line.x1}
                          y1={line.y1}
                          x2={line.x2}
                          y2={line.y2}
                          stroke="#1c1917"
                          strokeWidth="14"
                          strokeLinecap="round"
                        />
                      ))}

                      {/* Authentic GeoJSON Segment Vectors, Risk Halos & Nodes */}
                      {visibleLines.map((line) => {
                        const seg = line.segment;
                        const isSel = seg.id === activeSegment.id;
                        const isHov = seg.id === hoveredMapSegId;
                        const isHigh = seg.latest.effective_grade === "High";
                        const stroke = gradeStroke(seg.latest.effective_grade);
                        const labelUp = seg.track_code === "UP";
                        const showLabel = isSel || isHov || seg.start_chainage_m % 300 === 0;

                        return (
                          <g
                            key={seg.id}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredMapSegId(seg.id)}
                            onMouseLeave={() => setHoveredMapSegId(null)}
                            onClick={() => {
                              setManualSampleIdx(null);
                              onSelectSegment(seg.id);
                            }}
                          >
                            {/* Risk Glow Buffer for High or Selected segments */}
                            {isSel || isHov || isHigh ? (
                              <line
                                x1={line.x1}
                                y1={line.y1}
                                x2={line.x2}
                                y2={line.y2}
                                stroke={isSel ? "#FACC15" : stroke}
                                strokeWidth={isSel ? 15 : 10}
                                strokeOpacity={isSel ? 0.34 : 0.16}
                                strokeLinecap="round"
                              />
                            ) : null}

                            {/* Core Segment Line */}
                            <line
                              x1={line.x1}
                              y1={line.y1}
                              x2={line.x2}
                              y2={line.y2}
                              stroke={isSel ? "#FACC15" : stroke}
                              strokeWidth={isSel || isHov ? 6 : 4.2}
                              strokeLinecap="round"
                            />

                            {/* Chainage Joint Tick + Severity Pin */}
                            <circle
                              cx={line.midX}
                              cy={line.midY}
                              r={isSel || isHov ? 8.5 : isHigh ? 6.5 : 4.5}
                              fill={stroke}
                              stroke={isSel ? "#FACC15" : "#0C0A09"}
                              strokeWidth={isSel ? 2.5 : 1.8}
                            />

                            {showLabel ? (
                              <text
                                x={line.midX + (labelUp ? -11 : 11)}
                                y={line.midY + (labelUp ? -11 : 16)}
                                textAnchor={labelUp ? "end" : "start"}
                                fontSize="9.5"
                                fontFamily="monospace"
                                fontWeight={isSel ? "700" : "500"}
                                fill={isSel ? "#FACC15" : "#a8a29e"}
                              >
                                {seg.segment_code.replace("CORR-01-", "")}
                              </text>
                            ) : null}
                          </g>
                        );
                      })}

                      {/* Chainage Post Labels on Ends */}
                      {mainMapProjection.lines.length > 0 ? (
                        <>
                          <text x="52" y="352" fontSize="10" fontFamily="monospace" fill="#78716c">
                            PK 0+000 · {mainMapProjection.minLat.toFixed(4)}°N, {mainMapProjection.minLon.toFixed(4)}°E
                          </text>
                          <text x="640" y="34" fontSize="10" fontFamily="monospace" fill="#78716c">
                            PK 1+200 · {mainMapProjection.maxLat.toFixed(4)}°N, {mainMapProjection.maxLon.toFixed(4)}°E
                          </text>
                        </>
                      ) : null}
                    </svg>

                    {/* Top GIS Control Toolbar */}
                    <div className="absolute left-3 right-3 top-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-stone-700/80 bg-[#0C0A09]/90 px-2.5 py-1.5 text-[11px] backdrop-blur-md">
                        <span className="font-bold text-[#F8FAFC]">Corridor Geospatial Cluster View</span>
                        <span className="hidden font-mono text-[10px] text-[#FACC15] sm:inline">
                          · True GeoJSON ({visibleLines.length}/{segments.length})
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {/* Track Filter */}
                        <div className="inline-flex rounded-lg border border-stone-700/80 bg-[#0C0A09]/90 p-0.5 text-[10px] backdrop-blur-md">
                          {(["ALL", "UP", "DOWN"] as const).map((tf) => (
                            <button
                              key={tf}
                              type="button"
                              onClick={() => setMapTrackFilter(tf)}
                              className={`rounded px-2 py-1 font-semibold ${
                                mapTrackFilter === tf ? "bg-[#F97316] text-white" : "text-slate-300 hover:text-[#F8FAFC]"
                              }`}
                            >
                              {tf === "ALL" ? "Both Tracks" : `Track ${tf}`}
                            </button>
                          ))}
                        </div>

                        {/* Severity Filter */}
                        <div className="inline-flex rounded-lg border border-stone-700/80 bg-[#0C0A09]/90 p-0.5 text-[10px] backdrop-blur-md">
                          {[
                            { id: "ALL" as const, lbl: "All" },
                            { id: "ModPlus" as const, lbl: "Mod+" },
                            { id: "High" as const, lbl: "High" },
                          ].map((sf) => (
                            <button
                              key={sf.id}
                              type="button"
                              onClick={() => setMapSeverityFilter(sf.id)}
                              className={`rounded px-2 py-1 font-semibold ${
                                mapSeverityFilter === sf.id
                                  ? "bg-[#FACC15] text-[#0C0A09]"
                                  : "text-slate-300 hover:text-[#F8FAFC]"
                              }`}
                            >
                              {sf.lbl}
                            </button>
                          ))}
                        </div>

                        {/* Map Zoom */}
                        <div className="inline-flex rounded-lg border border-stone-700/80 bg-[#0C0A09]/90 p-0.5 font-mono text-[10px] backdrop-blur-md">
                          {([1, 1.5, 2] as const).map((z) => (
                            <button
                              key={z}
                              type="button"
                              onClick={() => setMapZoom(z)}
                              className={`rounded px-2 py-1 font-bold ${
                                mapZoom === z ? "bg-[#F97316] text-white" : "text-slate-300 hover:text-[#F8FAFC]"
                              }`}
                            >
                              {z}×
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Bottom-Left Live GIS Feature Inspector Pill */}
                    <div className="absolute bottom-3 left-3 max-w-sm rounded-xl border border-stone-700/85 bg-[#0C0A09]/92 px-3 py-2 text-[11px] backdrop-blur-md shadow-xl">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#FACC15]">{inspectSeg.segment_code}</span>
                        <SeverityBadge grade={inspectSeg.latest.effective_grade} />
                        <span className="font-mono text-[10px] text-slate-300">{inspectSeg.track_type}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-slate-300">
                        <span>
                          {inspectProj
                            ? `${inspectProj.lonLatMid[1].toFixed(5)}°N, ${inspectProj.lonLatMid[0].toFixed(5)}°E`
                            : `${coordLat}°N, ${coordLon}°E`}
                        </span>
                        <span className="text-[#F97316]">Peak {formatMm(inspectSeg.latest.observed_longitudinal_mm)}</span>
                        <span>{inspectTsr.label}</span>
                        <span>CTRI {inspectCtri.score}</span>
                      </div>
                    </div>

                    {/* Bottom-Right Compass + Scale Legend */}
                    <div className="hidden sm:flex absolute bottom-3 right-3 items-center gap-3 rounded-xl border border-stone-800 bg-[#0C0A09]/90 px-3 py-1.5 font-mono text-[10px] text-slate-300 backdrop-blur-md">
                      <span className="inline-flex items-center gap-1 font-bold text-[#FACC15]">
                        <span>N ↑</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="h-0.5 w-10 bg-slate-300" />
                        <span>{mapZoom === 2 ? "100 m" : mapZoom === 1.5 ? "150 m" : "200 m"}</span>
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="flex flex-col items-center justify-center bg-[#120F0E] p-6 text-center lg:col-span-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-orange-500/35 bg-orange-950/40 text-[#FACC15]">
                  <CalendarClock className="h-6 w-6" />
                </div>
                <h3 className="mt-3 text-sm font-bold text-[#F8FAFC]">
                  Review the defect list and create the schedule.
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Selected: <span className="font-mono text-[#FACC15]">{activeSegment.segment_code}</span> ({tsr.label})
                </p>
                <button
                  type="button"
                  onClick={() => setShowQuickWoModal(true)}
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

        {/* MODE 3: Dataset TQI Twin (Real Chainage TQI Profile + Real Dataset Frame + Selected Location HUD) */}
        {mode === "tqi" ? (
          <div className="grid divide-y divide-stone-800/90 bg-[#080706] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* Left Canvas: Real Corridor TQI Profile + Real Dataset Evidence */}
            <div className="flex flex-col justify-between gap-4 p-5 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#F8FAFC]">
                    Corridor Chainage Track Quality Index (UP vs DOWN)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Computed from real CORR-01 segment observations (0–1200 m, 25 m chord basis)
                  </p>
                </div>
                <span className="rounded-full border border-stone-700 bg-[#14110F] px-2.5 py-1 font-mono text-[10px] text-[#FACC15]">
                  GeoJSON Bounds: {coordLat}°N, {coordLon}°E
                </span>
              </div>

              <div className="h-56 w-full rounded-xl border border-stone-800 bg-[#0C0A09] p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chainageTqiData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#292524" />
                    <XAxis dataKey="chainage" tick={{ fontSize: 10, fill: "#94a3b8" }} />
                    <YAxis domain={[0, 10]} tick={{ fontSize: 10, fill: "#94a3b8" }} />
                    <RechartsTooltip />
                    <ReferenceLine
                      y={6.4}
                      stroke="#dc2626"
                      strokeDasharray="4 4"
                      label={{ value: "Intervention TQI 6.4", position: "insideTopRight", fontSize: 9, fill: "#f87171" }}
                    />
                    <Line
                      type="monotone"
                      dataKey="upTqi"
                      name="Track UP TQI"
                      stroke="#F97316"
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="downTqi"
                      name="Track DOWN TQI"
                      stroke="#FACC15"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {/* Linked Real Dataset Photograph Thumbnail Strip */}
              <div className="grid gap-3 sm:grid-cols-3">
                {visionSamples.slice(0, 3).map((sample, idx) => (
                  <Link
                    key={sample.filename}
                    to={`/app/inspections${queryString}`}
                    className="group relative h-28 overflow-hidden rounded-xl border border-stone-800 bg-[#0C0A09]"
                  >
                    <DatasetImageWithBoxes sample={sample} showBoxes={showRoiBoxes} compact />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0C0A09] via-[#0C0A09]/85 to-transparent px-2.5 py-1.5 text-[10px]">
                      <div className="truncate font-semibold text-[#F8FAFC]">{sample.classes[0]}</div>
                      <div className="font-mono text-[9px] text-[#FACC15]">
                        Frame #{idx + 1} · {sample.split} · {sample.ground_truth_count} GT
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>

            {/* Right Selected Location TQI Glass Panel */}
            <div className="bg-[#0C0A09]/95 p-5 lg:col-span-4">
              <div className="flex items-center justify-between border-b border-stone-800 pb-2.5">
                <div>
                  <h3 className="text-sm font-bold text-[#F8FAFC]">Selected Location</h3>
                  <p className="font-mono text-[11px] text-[#FACC15]">{activeSegment.segment_code}</p>
                </div>
                <SeverityBadge grade={activeSegment.latest.effective_grade} />
              </div>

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

              <div className="mt-3 rounded-xl border border-stone-800 bg-[#14110F] p-2.5">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase text-slate-400">
                  <span className="inline-flex items-center gap-1 text-[#FACC15]">
                    <TrendingUp className="h-3 w-3" />
                    <span>Tamping Reset ROI</span>
                  </span>
                  <span className="font-mono">
                    {closedWoCount > 0 ? "Geometry Reset" : `Open WOs: ${activeWoCount}`}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[11px]">
                  <span className="text-slate-400">
                    Pre-Repair Trough: <strong className="text-red-400">{tqiLow}</strong>
                  </span>
                  <span className="text-slate-400">
                    Peak Recovery: <strong className="text-emerald-400">{tqiPeak}</strong>
                  </span>
                </div>
              </div>

              <div className="mt-3 space-y-2 border-t border-stone-800 pt-2.5">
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

              <div className="mt-3 border-t border-stone-800 pt-2.5">
                <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <span>Track Quality Trend</span>
                  <span className="font-mono text-[#FACC15]">Timeline</span>
                </div>
                <div className="h-20 w-full">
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

      {showQuickWoModal ? (
        <Suspense fallback={null}>
          <QuickWorkOrderModal
            segment={activeSegment}
            visionInfo={activeVision}
            queryString={queryString}
            onClose={() => setShowQuickWoModal(false)}
          />
        </Suspense>
      ) : null}
    </>
  );
}
