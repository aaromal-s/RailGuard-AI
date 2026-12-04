import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  HelpCircle,
  Layers,
  Maximize2,
  Minimize2,
  Printer,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  apiRequest,
  formatChainage,
  formatMm,
  formatUtcDate,
  type Corridor,
  type MaintenanceQueueItem,
  type SegmentSummary,
  type WorkOrder,
} from "../../lib/api";
import { railguardService } from "../../lib/railguardService";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ChainageStrip, type ChainageSegmentNode } from "../../components/ChainageStrip";
import { ChartCard } from "../../components/ChartCard";
import { CorridorCockpitHero } from "../../components/CorridorCockpitHero";
import { ErrorState, LoadingState } from "../../components/DataState";
import { KpiCard } from "../../components/KpiCard";

const ExecutiveBriefModal = lazy(() =>
  import("../../components/ExecutiveBriefModal").then((m) => ({ default: m.ExecutiveBriefModal }))
);
import { CorridorToleranceScatter } from "../../components/CorridorToleranceScatter";
import { RepairDispatchTimeline } from "../../components/RepairDispatchTimeline";
import { SegmentInspectorDrawer } from "../../components/SegmentInspectorDrawer";
import { SensorHealthMatrix } from "../../components/SensorHealthMatrix";
import { SeverityBadge } from "../../components/SeverityBadge";
import { SpatialCorridorPanel } from "../../components/SpatialCorridorPanel";
import { StackedHealthChart } from "../../components/StackedHealthChart";
import { ForecastStatusBadge, VerificationBadge } from "../../components/StatusBadge";
import { TrvWaveformStrip } from "../../components/TrvWaveformStrip";

interface DashboardResponse {
  demo_mode: boolean;
  provenance_banner: string;
  kpis: {
    total_segments: number;
    assessed_segments: number;
    high_awaiting_review: number;
    high_total: number;
    forecast_coverage_pct: number;
    fresh_forecast_count: number;
    worsening_segments_count: number;
    open_work_orders: number;
  };
  grade_breakdown: Record<string, number>;
  chainage_strip: ChainageSegmentNode[];
  priority_segments: MaintenanceQueueItem[];
}

export function OverviewPage() {
  const { corridor, track, buildQueryString } = useWorkspaceFilters();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [selectedSegId, setSelectedSegId] = useState<number | null>(null);
  const [hoveredSegId, setHoveredSegId] = useState<number | null>(null);
  const [drawerSegId, setDrawerSegId] = useState<number | null>(null);
  const [gradeFilter, setGradeFilter] = useState<string[] | null>(null);
  const [showArimaForecast, setShowArimaForecast] = useState(true);
  const [telemetryMode, setTelemetryMode] = useState<"tolerance" | "waveform">("tolerance");
  const [trendMode, setTrendMode] = useState<"stacked" | "line">("stacked");
  const [overviewTab, setOverviewTab] = useState<"operations" | "trends" | "dispatch">("operations");
  const [focusMode, setFocusMode] = useState(false);
  const [showBriefModal, setShowBriefModal] = useState(false);

  useEffect(() => {
    const focusSeg = searchParams.get("focus_seg");
    if (focusSeg) {
      const parsed = Number(focusSeg);
      if (!Number.isNaN(parsed) && parsed > 0) {
        setOverviewTab("operations");
        setSelectedSegId(parsed);
      }
    }
  }, [searchParams]);

  useEffect(() => {
    if (!focusMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFocusMode(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusMode]);

  const qs = buildQueryString();
  const dashQuery = useQuery({
    queryKey: ["dashboard", corridor, track],
    queryFn: () => apiRequest<DashboardResponse>(`/dashboard${qs}`),
  });

  const segmentsQuery = useQuery({
    queryKey: ["overview-segments", corridor, track],
    queryFn: () => apiRequest<SegmentSummary[]>(`/segments${qs}`),
  });

  const corridorsQuery = useQuery({
    queryKey: ["corridors"],
    queryFn: () => apiRequest<Corridor[]>("/corridors"),
  });

  const activeCorr = corridorsQuery.data?.find((c) => c.code === corridor) || corridorsQuery.data?.[0];
  const corrId = activeCorr?.id;
  const forecastQuery = useQuery({
    queryKey: ["corridor-forecast", corrId],
    queryFn: () =>
      apiRequest<{
        status: string;
        observed_series: Array<{ period: string; median_mm: number }>;
        forecast_series: Array<{ period: string; predicted_mm: number }>;
      }>(`/corridors/${corrId}/forecast`),
    enabled: Boolean(corrId),
  });

  const timelineQuery = useQuery({
    queryKey: ["corridor-timeline", corrId, track],
    queryFn: () => railguardService.getCorridorTimeline(corrId!, track || undefined),
    enabled: Boolean(corrId),
  });

  const visionQuery = useQuery({
    queryKey: ["vision-recent-by-segment"],
    queryFn: () => railguardService.getRecentVisionBySegment(),
  });

  const workOrdersQuery = useQuery({
    queryKey: ["overview-wos", corridor, track],
    queryFn: () =>
      apiRequest<{ items: WorkOrder[] }>(`/work-orders${buildQueryString({ page: "1", page_size: "50" })}`),
  });

  const segments = segmentsQuery.data || [];
  const woItems = workOrdersQuery.data?.items || [];

  const { pendingInspections, highUncertaintyCount, defectCategoryData } = useMemo(() => {
    const pending = segments.filter((s) => s.latest.verification_status === "awaiting_review").length;
    const highUnc = segments.filter(
      (s) => railguardService.deriveUncertainty(s).engineeringCertainty === "Low Certainty (Review Required)"
    ).length;
    const catData = [
      { category: "Critical (>15mm)", count: segments.filter((s) => (s.latest.observed_longitudinal_mm ?? 0) > 15).length },
      {
        category: "Moderate (10-15)",
        count: segments.filter((s) => {
          const v = s.latest.observed_longitudinal_mm ?? 0;
          return v > 10 && v <= 15;
        }).length,
      },
      {
        category: "Low (6-10mm)",
        count: segments.filter((s) => {
          const v = s.latest.observed_longitudinal_mm ?? 0;
          return v > 6 && v <= 10;
        }).length,
      },
      { category: "Worsening (30d)", count: dashQuery.data?.kpis.worsening_segments_count ?? 0 },
    ];
    return { pendingInspections: pending, highUncertaintyCount: highUnc, defectCategoryData: catData };
  }, [segments, dashQuery.data?.kpis.worsening_segments_count]);

  const maintenanceStatusData = useMemo(
    () =>
      ["Open", "Assigned", "In Progress", "Closed"].map((st) => ({
        status: st,
        count: woItems.filter((w) => w.status === st).length,
      })),
    [woItems]
  );

  const trendData = useMemo(() => {
    const observedPts = (forecastQuery.data?.observed_series || []).map((o) => ({
      period: o.period,
      median_mm: o.median_mm,
      forecast_mm: null as number | null,
    }));
    const forecastPts =
      showArimaForecast && forecastQuery.data?.forecast_series?.length
        ? forecastQuery.data.forecast_series.map((f) => ({
            period: f.period,
            median_mm: null as number | null,
            forecast_mm: f.predicted_mm,
          }))
        : [];
    return [...observedPts, ...forecastPts];
  }, [forecastQuery.data, showArimaForecast]);

  if (dashQuery.isLoading) return <LoadingState label="Loading corridor operations overview..." />;
  if (dashQuery.isError) {
    return <ErrorState message={(dashQuery.error as Error).message} onRetry={() => dashQuery.refetch()} />;
  }

  const data = dashQuery.data!;
  const kpis = data.kpis;

  const normalCount = data.grade_breakdown.Normal || 0;
  const warningCount = (data.grade_breakdown.Low || 0) + (data.grade_breakdown.Moderate || 0);
  const criticalCount = data.grade_breakdown.High || 0;

  const donutData = [
    { name: "Normal", value: normalCount, color: "#16a34a" },
    { name: "Low", value: data.grade_breakdown.Low || 0, color: "#f59e0b" },
    { name: "Moderate", value: data.grade_breakdown.Moderate || 0, color: "#d97706" },
    { name: "High (Critical)", value: criticalCount, color: "#dc2626" },
  ];

  // Compute historical KPI sparklines & month-over-month deltas
  const timeline = timelineQuery.data;
  const periods = timeline?.periods || [];
  const normalSeries = periods.map((p) => timeline!.snapshots[p]?.summary.normal ?? 0);
  const warningSeries = periods.map((p) => timeline!.snapshots[p]?.summary.warning ?? 0);
  const highSeries = periods.map((p) => timeline!.snapshots[p]?.summary.high ?? 0);
  const medianSeries = periods.map((p) => timeline!.snapshots[p]?.summary.median_mm ?? 0);

  const calcDelta = (arr: number[], suffix = "") => {
    if (arr.length < 2) return null;
    const diff = arr[arr.length - 1] - arr[arr.length - 2];
    const sign = diff > 0 ? "+" : "";
    return { diff, label: `${sign}${Number.isInteger(diff) ? diff : diff.toFixed(1)}${suffix} vs prior period` };
  };
  const normalDelta = calcDelta(normalSeries);
  const warningDelta = calcDelta(warningSeries);
  const highDelta = calcDelta(highSeries);
  const medianDelta = calcDelta(medianSeries, " mm");

  const openWoSegmentIds = new Set(woItems.filter((w) => w.status !== "Closed").map((w) => w.segment_id));
  const verifiedHighNeedingWo = segments.filter(
    (s) =>
      s.latest.effective_grade === "High" &&
      s.latest.verification_status === "verified" &&
      !openWoSegmentIds.has(s.id)
  ).length;

  const filteredPriorityRows = gradeFilter?.length
    ? data.priority_segments.filter((r) => r.effective_grade !== null && gradeFilter.includes(r.effective_grade))
    : data.priority_segments;

  const toggleGradeFilter = (grades: string[]) => {
    setGradeFilter((prev) => {
      if (prev && prev.length === grades.length && prev.every((g, i) => g === grades[i])) {
        return null;
      }
      return grades;
    });
  };

  const drawerSegment = segments.find((s) => s.id === drawerSegId) || null;
  const visionBySegment = visionQuery.data?.items || {};

  const handleGenerateReport = () => {
    railguardService.exportRowsToCsv(
      "railguard_overview_report.csv",
      ["Segment", "Track", "Chainage", "Severity", "Review Status", "Observed (mm)", "30d Delta (mm)", "Forecast Status"],
      data.priority_segments.map((r) => [
        r.segment_code,
        r.track_code,
        formatChainage(r.start_chainage_m, r.end_chainage_m),
        r.effective_grade,
        r.verification_status,
        r.observed_longitudinal_mm,
        r.forecasted_change_mm,
        r.forecast_status,
      ])
    );
  };

  const priorityAndRecentSection = (
    <div className="grid gap-4 lg:grid-cols-12">
      <section className="liquid-glass animate-fade-up overflow-hidden rounded-2xl lg:col-span-7">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-[#F8FAFC]">High-Priority Maintenance Queue</h2>
            <p className="text-xs text-slate-400">Top ranked segments for planner intervention</p>
          </div>
          <div className="flex items-center gap-3">
            <Link to={`/app/maintenance/simulator${qs}`} className="text-xs font-semibold text-sky-400 hover:underline">
              Tamping Simulator →
            </Link>
            <Link to={`/app/maintenance/queue${qs}`} className="text-xs font-semibold text-[#FACC15] hover:underline">
              Full Queue →
            </Link>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#080D16] text-[11px] font-semibold uppercase text-slate-400">
              <tr>
                <th className="px-4 py-2">Segment</th>
                <th className="px-3 py-2">Severity</th>
                <th className="px-3 py-2 text-right">Observed</th>
                <th className="px-3 py-2 text-right">30d Δ</th>
                <th className="px-3 py-2">Freshness</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredPriorityRows.slice(0, 6).map((row) => (
                <tr
                  key={row.segment_id}
                  onMouseEnter={() => setHoveredSegId(row.segment_id)}
                  onMouseLeave={() => setHoveredSegId(null)}
                  onClick={() => {
                    setSelectedSegId(row.segment_id);
                    setDrawerSegId(row.segment_id);
                  }}
                  className="cursor-pointer hover:bg-slate-900/70"
                >
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#FACC15]">
                    <Link
                      to={`/app/segments/${row.segment_id}${qs}`}
                      onClick={(e) => e.stopPropagation()}
                      className="hover:underline"
                    >
                      {row.segment_code}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5">
                    <SeverityBadge grade={row.effective_grade} />
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                    {formatMm(row.observed_longitudinal_mm)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                    {formatMm(row.forecasted_change_mm, true)}
                  </td>
                  <td className="px-3 py-2.5">
                    <ForecastStatusBadge status={row.forecast_status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="liquid-glass animate-fade-up overflow-hidden rounded-2xl lg:col-span-5">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-[#F8FAFC]">Recent Inspections</h2>
            <p className="text-xs text-slate-400">Latest recorded segment observations</p>
          </div>
          <Link to={`/app/inspections${qs}`} className="text-xs font-semibold text-[#FACC15] hover:underline">
            Upload CSV →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#080D16] text-[11px] font-semibold uppercase text-slate-400">
              <tr>
                <th className="px-4 py-2">Segment</th>
                <th className="px-3 py-2">Review</th>
                <th className="px-3 py-2">Observed (UTC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {[...data.priority_segments]
                .sort((a, b) => (b.observed_at || "").localeCompare(a.observed_at || ""))
                .slice(0, 6)
                .map((row) => (
                  <tr key={row.segment_id} className="hover:bg-slate-900/70">
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-200">
                      <Link to={`/app/segments/${row.segment_id}${qs}`} className="hover:text-[#FACC15] hover:underline">
                        {row.segment_code}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">
                      <VerificationBadge status={row.verification_status} />
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-400">
                      {formatUtcDate(row.observed_at)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );

  return (
    <div className={focusMode ? "fixed inset-0 z-40 space-y-4 overflow-y-auto bg-[#080D16] p-4 lg:p-6" : "space-y-4"}>
      <div className="liquid-glass animate-fade-up flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-[#F8FAFC]">Corridor Operations Overview</h1>
            <span className="rounded-full border border-orange-500/40 bg-sky-950/45 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#FACC15]">
              CONTROL ROOM
            </span>
          </div>
          {!focusMode ? <p className="mt-0.5 text-[11px] text-slate-400">{data.provenance_banner}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Sub-view navigation tabs */}
          <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900/80 p-0.5 text-xs">
            {[
              { id: "operations" as const, label: "Live Operations" },
              { id: "trends" as const, label: "Health & Trends" },
              { id: "dispatch" as const, label: "Dispatch & Sensors" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setOverviewTab(t.id)}
                className={`rounded-md px-2.5 py-1.5 font-semibold transition ${
                  overviewTab === t.id ? "bg-[#0284C7] text-white" : "text-slate-400 hover:text-[#F8FAFC]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {overviewTab === "operations" ? (
            <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900/80 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTelemetryMode("tolerance")}
                className={`rounded-md px-2.5 py-1.5 font-semibold transition ${
                  telemetryMode === "tolerance" ? "bg-[#0284C7] text-white" : "text-slate-400 hover:text-[#F8FAFC]"
                }`}
              >
                Tolerance Bands
              </button>
              <button
                type="button"
                onClick={() => setTelemetryMode("waveform")}
                className={`rounded-md px-2.5 py-1.5 font-semibold transition ${
                  telemetryMode === "waveform" ? "bg-[#0284C7] text-white" : "text-slate-400 hover:text-[#F8FAFC]"
                }`}
              >
                TRV 4-Channel Trace
              </button>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => setFocusMode((f) => !f)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            title="Toggle Fullscreen Control Room Mode"
          >
            {focusMode ? <Minimize2 className="h-3.5 w-3.5 text-[#FACC15]" /> : <Maximize2 className="h-3.5 w-3.5 text-[#FACC15]" />}
            <span>{focusMode ? "Exit Focus" : "Focus Mode"}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowBriefModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/80 px-2.5 py-1.5 text-xs font-semibold text-[#FACC15] hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Shift Brief / PDF</span>
          </button>

          <button
            type="button"
            onClick={handleGenerateReport}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#0369A1]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Generate Report</span>
          </button>
        </div>
      </div>

      {/* Immediate Action Triage Banner */}
      {kpis.high_awaiting_review > 0 || verifiedHighNeedingWo > 0 ? (
        <div className="liquid-glass animate-fade-up flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#F8FAFC]">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <span>Needs Immediate Attention:</span>
            </span>
            {kpis.high_awaiting_review > 0 ? (
              <Link
                to={`/app/maintenance/queue${buildQueryString({ severity: "High", awaiting_review: "true" })}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-red-950/50 px-2.5 py-0.5 font-semibold text-red-400 hover:bg-red-950/75"
              >
                <span className="h-2 w-2 rounded-full bg-red-500 animate-rail-pulse" />
                <span>{kpis.high_awaiting_review} unreviewed High-severity alerts</span>
              </Link>
            ) : null}
            {verifiedHighNeedingWo > 0 ? (
              <Link
                to={`/app/maintenance/queue${buildQueryString({ severity: "High" })}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-950/45 px-2.5 py-0.5 font-semibold text-amber-300 hover:bg-amber-950/75"
              >
                <span>{verifiedHighNeedingWo} verified High segments without open work order</span>
              </Link>
            ) : null}
          </div>
          {gradeFilter ? (
            <button
              type="button"
              onClick={() => setGradeFilter(null)}
              className="inline-flex items-center gap-1 rounded-full border border-slate-800 bg-[#0F172A] px-2.5 py-0.5 font-semibold text-slate-300 hover:bg-slate-900/70"
            >
              <span>Filter: {gradeFilter.join(", ")}</span>
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Compact Single-Row KPI Telemetry Ribbon */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          compact
          label="Total Segments"
          value={kpis.total_segments}
          sublabel={`${kpis.assessed_segments} assessed`}
          sparkline={medianSeries}
          icon={Layers}
          tone="primary"
          to={`/app/network${qs}`}
        />
        <KpiCard
          compact
          label="Normal"
          value={normalCount}
          sublabel={normalDelta?.label?.replace(" vs prior period", "")}
          sparkline={normalSeries}
          icon={CheckCircle2}
          tone="normal"
          to={`/app/network${buildQueryString({ severity: "Normal" })}`}
        />
        <KpiCard
          compact
          label="Warning"
          value={warningCount}
          sublabel={warningDelta?.label?.replace(" vs prior period", "")}
          sparkline={warningSeries}
          icon={AlertTriangle}
          tone="warning"
          to={`/app/network${buildQueryString({ severity: "Moderate" })}`}
        />
        <KpiCard
          compact
          label="Critical (High)"
          value={criticalCount}
          sublabel={`${kpis.high_awaiting_review} unreviewed`}
          sparkline={highSeries}
          icon={AlertOctagon}
          tone="critical"
          to={`/app/maintenance/queue${buildQueryString({ severity: "High", awaiting_review: "true" })}`}
        />
        <KpiCard
          compact
          label="Pending Reviews"
          value={pendingInspections}
          sublabel="sign-off"
          icon={ClipboardCheck}
          tone="warning"
          to={`/app/maintenance/queue${buildQueryString({ awaiting_review: "true" })}`}
        />
        <KpiCard
          compact
          label="High Uncertainty"
          value={highUncertaintyCount}
          sublabel={`${kpis.forecast_coverage_pct.toFixed(0)}% fresh`}
          icon={HelpCircle}
          tone="neutral"
          to={`/app/predictions${qs}`}
        />
      </div>

      {overviewTab === "operations" ? (
        <>
          <CorridorCockpitHero
            segments={segments}
            prioritySegments={data.priority_segments}
            workOrders={woItems}
            timeline={timeline}
            visionBySegment={visionBySegment}
            selectedSegmentId={selectedSegId}
            queryString={qs}
            onSelectSegment={(id) => {
              setSelectedSegId(id);
            }}
            onOpenDrawer={(id) => {
              setSelectedSegId(id);
              setDrawerSegId(id);
            }}
          />

          <SpatialCorridorPanel
            segments={segments}
            visionBySegment={visionBySegment}
            selectedSegmentId={selectedSegId}
            hoveredSegmentId={hoveredSegId}
            onHoverSegment={setHoveredSegId}
            onSelectSegment={(id) => {
              setSelectedSegId(id);
              setDrawerSegId(id);
            }}
          />

          {telemetryMode === "tolerance" ? (
            <CorridorToleranceScatter
              segments={segments}
              selectedSegmentId={selectedSegId}
              hoveredSegmentId={hoveredSegId}
              onHoverSegment={setHoveredSegId}
              onSelectSegment={(id) => {
                setSelectedSegId(id);
                setDrawerSegId(id);
              }}
            />
          ) : (
            <TrvWaveformStrip
              segments={segments}
              onHoverSegment={setHoveredSegId}
              onSelectSegment={(id) => {
                setSelectedSegId(id);
                setDrawerSegId(id);
              }}
            />
          )}

          <ChartCard
            title="Corridor Chainage Schematic"
            subtitle="Click any 100 m segment block to open the quick telemetry drawer"
            actions={
              selectedSegId ? (
                <button
                  type="button"
                  onClick={() => navigate(`/app/segments/${selectedSegId}${qs}`)}
                  className="rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0369A1]"
                >
                  Open Selected Segment
                </button>
              ) : null
            }
          >
            <ChainageStrip
              segments={data.chainage_strip}
              selectedSegmentId={selectedSegId}
              hoveredSegmentId={hoveredSegId}
              highlightedGrades={gradeFilter}
              visionBySegment={visionBySegment}
              timeline={timeline}
              onHover={setHoveredSegId}
              onSelect={(id) => {
                setSelectedSegId(id);
                setDrawerSegId(id);
              }}
            />
          </ChartCard>

          {priorityAndRecentSection}
        </>
      ) : null}

      {overviewTab === "trends" ? (
        <>
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <CorridorToleranceScatter
                segments={segments}
                selectedSegmentId={selectedSegId}
                hoveredSegmentId={hoveredSegId}
                onHoverSegment={setHoveredSegId}
                onSelectSegment={(id) => {
                  setSelectedSegId(id);
                  setDrawerSegId(id);
                }}
              />
            </div>
            <div className="lg:col-span-5">
              <ChartCard
                title={trendMode === "stacked" ? "Fleet Health Evolution" : "Track Condition Trend"}
                subtitle={
                  trendMode === "stacked"
                    ? "Monthly Normal / At-Risk / Poor segment share over time"
                    : "Monthly corridor median deviation vs EN 13848 thresholds"
                }
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-md border border-slate-800 bg-[#0F172A] p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setTrendMode("stacked")}
                        className={`rounded px-2 py-0.5 font-semibold ${
                          trendMode === "stacked" ? "bg-[#0284C7] text-white" : "text-slate-400"
                        }`}
                      >
                        Health %
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrendMode("line")}
                        className={`rounded px-2 py-0.5 font-semibold ${
                          trendMode === "line" ? "bg-[#0284C7] text-white" : "text-slate-400"
                        }`}
                      >
                        Median mm
                      </button>
                    </div>
                    {trendMode === "line" ? (
                      <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-slate-400">
                        <input
                          type="checkbox"
                          checked={showArimaForecast}
                          onChange={(e) => setShowArimaForecast(e.target.checked)}
                          className="rounded border-slate-700 text-[#FACC15]"
                        />
                        <span>ARIMA</span>
                      </label>
                    ) : null}
                    <Link to={`/app/analytics/trends${qs}`} className="text-xs font-semibold text-[#FACC15] hover:underline">
                      Full ARIMA →
                    </Link>
                  </div>
                }
              >
                {trendMode === "stacked" ? (
                  <StackedHealthChart timeline={timeline} />
                ) : (
                  <div className="h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={trendData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                        <YAxis unit=" mm" domain={[0, "auto"]} tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <ReferenceLine
                          y={10}
                          stroke="#d97706"
                          strokeDasharray="4 4"
                          label={{ value: "EN 10mm", position: "insideTopRight", fontSize: 9, fill: "#b45309" }}
                        />
                        <ReferenceLine
                          y={15}
                          stroke="#dc2626"
                          strokeDasharray="4 4"
                          label={{ value: "EN 15mm", position: "insideTopRight", fontSize: 9, fill: "#b91c1c" }}
                        />
                        <Line
                          type="monotone"
                          dataKey="median_mm"
                          name="Observed Median (mm)"
                          stroke="#F97316"
                          strokeWidth={2.5}
                          dot={{ r: 2.5 }}
                          connectNulls={false}
                          isAnimationActive={false}
                        />
                        {showArimaForecast ? (
                          <Line
                            type="monotone"
                            dataKey="forecast_mm"
                            name="ARIMA Forecast (mm)"
                            stroke="#FACC15"
                            strokeWidth={2}
                            strokeDasharray="5 4"
                            dot={{ r: 2.5 }}
                            connectNulls={false}
                            isAnimationActive={false}
                          />
                        ) : null}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </ChartCard>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title="Severity Distribution"
              subtitle="Click a severity slice or row to cross-filter"
              actions={
                gradeFilter ? (
                  <button
                    type="button"
                    onClick={() => setGradeFilter(null)}
                    className="text-xs font-semibold text-[#FACC15] hover:underline"
                  >
                    Clear ({gradeFilter.join("/")})
                  </button>
                ) : null
              }
            >
              <div className="grid items-center gap-4 sm:grid-cols-2">
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={donutData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={44}
                        outerRadius={70}
                        paddingAngle={2}
                        isAnimationActive={false}
                        onClick={(entry: { name?: string }) => {
                          const raw = (entry?.name || "").startsWith("High") ? "High" : entry?.name;
                          if (raw) toggleGradeFilter([raw]);
                        }}
                        className="cursor-pointer"
                      >
                        {donutData.map((d) => {
                          const key = d.name.startsWith("High") ? "High" : d.name;
                          const active = !gradeFilter || gradeFilter.includes(key);
                          return <Cell key={d.name} fill={d.color} fillOpacity={active ? 1 : 0.25} />;
                        })}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2 text-xs">
                  {donutData.map((d) => {
                    const key = d.name.startsWith("High") ? "High" : d.name;
                    const isSelected = gradeFilter?.includes(key) ?? false;
                    return (
                      <button
                        key={d.name}
                        type="button"
                        onClick={() => toggleGradeFilter([key])}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left transition ${
                          isSelected
                            ? "border border-[#0EA5E9] bg-sky-950/45 ring-1 ring-[#F97316]/30"
                            : "bg-[#080D16] hover:bg-slate-700/70"
                        }`}
                      >
                        <span className="flex items-center gap-2 font-medium text-slate-300">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                          {d.name}
                        </span>
                        <span className="font-bold tabular-nums text-[#F8FAFC]">{d.value}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </ChartCard>

            <ChartCard
              title="Defect Severity & Worsening Profile"
              subtitle="Click a bar to cross-filter matching segments"
            >
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={defectCategoryData}
                    onClick={(state: { activeLabel?: string }) => {
                      const lbl = state?.activeLabel || "";
                      if (lbl.startsWith("Critical")) toggleGradeFilter(["High"]);
                      else if (lbl.startsWith("Moderate")) toggleGradeFilter(["Moderate"]);
                      else if (lbl.startsWith("Low")) toggleGradeFilter(["Low"]);
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#F97316" radius={[4, 4, 0, 0]} className="cursor-pointer" isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          {priorityAndRecentSection}
        </>
      ) : null}

      {overviewTab === "dispatch" ? (
        <>
          <RepairDispatchTimeline workOrders={woItems} />
          <SensorHealthMatrix segments={segments} />
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <ChartCard
                title="Maintenance Work-Order Status"
                subtitle="Persisted intervention lifecycle counts"
                actions={
                  <Link to={`/app/maintenance/work-orders${qs}`} className="text-xs font-semibold text-[#FACC15] hover:underline">
                    Work Orders →
                  </Link>
                }
              >
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={maintenanceStatusData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#FACC15" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>
            </div>
            <div className="lg:col-span-8">{priorityAndRecentSection}</div>
          </div>
        </>
      ) : null}

      <SegmentInspectorDrawer
        segment={drawerSegment}
        visionInfo={drawerSegment ? visionBySegment[drawerSegment.segment_code] : undefined}
        onClose={() => setDrawerSegId(null)}
      />

      {showBriefModal ? (
        <Suspense fallback={null}>
          <ExecutiveBriefModal
            corridorLabel={activeCorr?.name || corridor || "CORR-01"}
            segments={segments}
            prioritySegments={data.priority_segments}
            workOrders={woItems}
            visionBySegment={visionBySegment}
            onClose={() => setShowBriefModal(false)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
