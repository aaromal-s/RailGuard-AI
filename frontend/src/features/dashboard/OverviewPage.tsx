import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  HelpCircle,
  Layers,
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
import { ErrorState, LoadingState } from "../../components/DataState";
import { KpiCard } from "../../components/KpiCard";
import { SeverityBadge } from "../../components/SeverityBadge";
import { ForecastStatusBadge, VerificationBadge } from "../../components/StatusBadge";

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
  const [selectedSegId, setSelectedSegId] = useState<number | null>(null);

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

  const corrId = corridorsQuery.data?.[0]?.id;
  const forecastQuery = useQuery({
    queryKey: ["corridor-forecast", corrId],
    queryFn: () =>
      apiRequest<{
        observed_series: Array<{ period: string; median_mm: number }>;
      }>(`/corridors/${corrId}/forecast`),
    enabled: Boolean(corrId),
  });

  const workOrdersQuery = useQuery({
    queryKey: ["overview-wos", corridor, track],
    queryFn: () =>
      apiRequest<{ items: WorkOrder[] }>(`/work-orders${buildQueryString({ page: "1", page_size: "50" })}`),
  });

  if (dashQuery.isLoading) return <LoadingState label="Loading corridor operations overview..." />;
  if (dashQuery.isError) {
    return <ErrorState message={(dashQuery.error as Error).message} onRetry={() => dashQuery.refetch()} />;
  }

  const data = dashQuery.data!;
  const segments = segmentsQuery.data || [];
  const kpis = data.kpis;

  const normalCount = data.grade_breakdown.Normal || 0;
  const warningCount = (data.grade_breakdown.Low || 0) + (data.grade_breakdown.Moderate || 0);
  const criticalCount = data.grade_breakdown.High || 0;
  const pendingInspections = segments.filter((s) => s.latest.verification_status === "awaiting_review").length;
  const highUncertaintyCount = segments.filter(
    (s) => railguardService.deriveUncertainty(s).engineeringCertainty === "Low Certainty (Review Required)"
  ).length;

  const donutData = [
    { name: "Normal", value: normalCount, color: "#16a34a" },
    { name: "Low", value: data.grade_breakdown.Low || 0, color: "#f59e0b" },
    { name: "Moderate", value: data.grade_breakdown.Moderate || 0, color: "#d97706" },
    { name: "High (Critical)", value: criticalCount, color: "#dc2626" },
  ];

  // Defect category count derived from latest segment longitudinal & quality readings
  const defectCategoryData = [
    { category: "Critical (>15mm)", count: segments.filter((s) => (s.latest.observed_longitudinal_mm ?? 0) > 15).length },
    { category: "Moderate (10-15)", count: segments.filter((s) => {
      const v = s.latest.observed_longitudinal_mm ?? 0;
      return v > 10 && v <= 15;
    }).length },
    { category: "Low (6-10mm)", count: segments.filter((s) => {
      const v = s.latest.observed_longitudinal_mm ?? 0;
      return v > 6 && v <= 10;
    }).length },
    { category: "Worsening (30d)", count: kpis.worsening_segments_count },
  ];

  const woItems = workOrdersQuery.data?.items || [];
  const maintenanceStatusData = ["Open", "Assigned", "In Progress", "Closed"].map((st) => ({
    status: st,
    count: woItems.filter((w) => w.status === st).length,
  }));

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

  return (
    <div className="space-y-5">
      <div className="liquid-glass animate-fade-up flex flex-wrap items-start justify-between gap-3 rounded-2xl p-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Corridor Operations Overview</h1>
          <p className="mt-0.5 text-xs text-slate-600">{data.provenance_banner}</p>
        </div>
        <button
          type="button"
          onClick={handleGenerateReport}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2376E8] px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#1b64ca]"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Generate Report</span>
        </button>
      </div>

      {/* 6 KPI Cards */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="Total Segments"
          value={kpis.total_segments}
          sublabel={`${kpis.assessed_segments} assessed`}
          icon={Layers}
          tone="primary"
          to={`/app/network${qs}`}
          linkLabel="View network"
        />
        <KpiCard
          label="Normal"
          value={normalCount}
          icon={CheckCircle2}
          tone="normal"
          to={`/app/network${buildQueryString({ severity: "Normal" })}`}
          linkLabel="Filter normal"
        />
        <KpiCard
          label="Warning (Low/Mod)"
          value={warningCount}
          icon={AlertTriangle}
          tone="warning"
          to={`/app/network${buildQueryString({ severity: "Moderate" })}`}
          linkLabel="Filter warning"
        />
        <KpiCard
          label="Critical (High)"
          value={criticalCount}
          sublabel={`${kpis.high_awaiting_review} unreviewed`}
          icon={AlertOctagon}
          tone="critical"
          to={`/app/maintenance/queue${buildQueryString({ severity: "High", awaiting_review: "true" })}`}
          linkLabel="Review in queue"
        />
        <KpiCard
          label="Pending Reviews"
          value={pendingInspections}
          icon={ClipboardCheck}
          tone="warning"
          to={`/app/maintenance/queue${buildQueryString({ awaiting_review: "true" })}`}
          linkLabel="Verify grades"
        />
        <KpiCard
          label="High Uncertainty"
          value={highUncertaintyCount}
          sublabel={`${kpis.forecast_coverage_pct.toFixed(0)}% fresh`}
          icon={HelpCircle}
          tone="neutral"
          to={`/app/predictions${qs}`}
          linkLabel="Inspect certainty"
        />
      </div>

      {/* 4 Charts Row */}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Severity Distribution" subtitle="Current effective grades across monitored segments">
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
                  >
                    {donutData.map((d) => (
                      <Cell key={d.name} fill={d.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-2 text-xs">
              {donutData.map((d) => (
                <div key={d.name} className="flex items-center justify-between rounded-lg bg-[#F3F6FA] px-3 py-1.5">
                  <span className="flex items-center gap-2 font-medium text-slate-700">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                    {d.name}
                  </span>
                  <span className="font-bold tabular-nums text-slate-900">{d.value}</span>
                </div>
              ))}
            </div>
          </div>
        </ChartCard>

        <ChartCard
          title="Track Condition Trend"
          subtitle="Monthly corridor median longitudinal deviation (mm)"
          actions={
            <Link to={`/app/analytics/trends${qs}`} className="text-xs font-semibold text-[#2376E8] hover:underline">
              Full ARIMA View →
            </Link>
          }
        >
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={forecastQuery.data?.observed_series || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                <YAxis unit=" mm" tick={{ fontSize: 10 }} />
                <Tooltip formatter={(val: unknown) => [`${Number(val).toFixed(2)} mm`, "Median"]} />
                <Line
                  type="monotone"
                  dataKey="median_mm"
                  stroke="#2376E8"
                  strokeWidth={2.5}
                  dot={{ r: 2.5 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Defect Severity &amp; Worsening Profile" subtitle="Segments grouped by deviation band and 30d forecast risk">
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={defectCategoryData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#2376E8" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          title="Maintenance Work-Order Status"
          subtitle="Persisted intervention lifecycle counts"
          actions={
            <Link to={`/app/maintenance/work-orders${qs}`} className="text-xs font-semibold text-[#2376E8] hover:underline">
              Work Orders →
            </Link>
          }
        >
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={maintenanceStatusData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#101D30" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      {/* Corridor Chainage Strip */}
      <ChartCard
        title="Corridor Chainage Schematic"
        subtitle="Click any 100 m segment block to inspect telemetry"
        actions={
          selectedSegId ? (
            <button
              type="button"
              onClick={() => navigate(`/app/segments/${selectedSegId}${qs}`)}
              className="rounded-lg bg-[#2376E8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1b64ca]"
            >
              Open Selected Segment
            </button>
          ) : null
        }
      >
        <ChainageStrip
          segments={data.chainage_strip}
          selectedSegmentId={selectedSegId}
          onSelect={(id) => setSelectedSegId(id)}
        />
      </ChartCard>

      {/* High-Priority Maintenance Queue & Recent Inspections */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="liquid-glass animate-fade-up overflow-hidden rounded-2xl lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">High-Priority Maintenance Queue</h2>
              <p className="text-xs text-slate-500">Top ranked segments for planner intervention</p>
            </div>
            <Link to={`/app/maintenance/queue${qs}`} className="text-xs font-semibold text-[#2376E8] hover:underline">
              Full Queue →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-[#F3F6FA] text-[11px] font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2">Segment</th>
                  <th className="px-3 py-2">Severity</th>
                  <th className="px-3 py-2 text-right">Observed</th>
                  <th className="px-3 py-2 text-right">30d Δ</th>
                  <th className="px-3 py-2">Freshness</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.priority_segments.slice(0, 6).map((row) => (
                  <tr
                    key={row.segment_id}
                    onClick={() => setSelectedSegId(row.segment_id)}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#2376E8]">
                      <Link to={`/app/segments/${row.segment_id}${qs}`} className="hover:underline">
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
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Recent Inspections</h2>
              <p className="text-xs text-slate-500">Latest recorded segment observations</p>
            </div>
            <Link to={`/app/inspections${qs}`} className="text-xs font-semibold text-[#2376E8] hover:underline">
              Upload CSV →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-[#F3F6FA] text-[11px] font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2">Segment</th>
                  <th className="px-3 py-2">Review</th>
                  <th className="px-3 py-2">Observed (UTC)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...data.priority_segments]
                  .sort((a, b) => (b.observed_at || "").localeCompare(a.observed_at || ""))
                  .slice(0, 6)
                  .map((row) => (
                    <tr key={row.segment_id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">
                        <Link to={`/app/segments/${row.segment_id}${qs}`} className="hover:text-[#2376E8] hover:underline">
                          {row.segment_code}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5">
                        <VerificationBadge status={row.verification_status} />
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-600">
                        {formatUtcDate(row.observed_at)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
