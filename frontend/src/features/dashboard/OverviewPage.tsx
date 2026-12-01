import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  ExternalLink,
  TrendingUp,
  Wrench,
} from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import {
  apiRequest,
  formatChainage,
  formatMm,
  formatUtcDate,
  type MaintenanceQueueItem,
} from "../../lib/api";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ChainageStrip, type ChainageSegmentNode } from "../../components/ChainageStrip";
import { ErrorState, LoadingState } from "../../components/DataState";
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

const DONUT_COLORS: Record<string, string> = {
  High: "#dc2626",
  Moderate: "#f59e0b",
  Low: "#2563eb",
  Normal: "#94a3b8",
};

export function OverviewPage() {
  const { corridor, track, buildQueryString } = useWorkspaceFilters();
  const navigate = useNavigate();
  const [selectedSegId, setSelectedSegId] = useState<number | null>(null);

  const qs = buildQueryString();
  const dashQuery = useQuery({
    queryKey: ["dashboard", corridor, track],
    queryFn: () => apiRequest<DashboardResponse>(`/dashboard${qs}`),
  });

  if (dashQuery.isLoading) return <LoadingState label="Loading corridor overview..." />;
  if (dashQuery.isError) {
    return <ErrorState message={(dashQuery.error as Error).message} onRetry={() => dashQuery.refetch()} />;
  }

  const data = dashQuery.data!;
  const kpis = data.kpis;

  const pieData = ["High", "Moderate", "Low", "Normal"].map((name) => ({
    name,
    value: data.grade_breakdown[name] || 0,
    color: DONUT_COLORS[name],
  }));

  const selectedNode =
    data.chainage_strip.find((s) => s.segment_id === selectedSegId) ||
    data.priority_segments[0] ||
    null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">Corridor Operations Overview</h1>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
              {kpis.total_segments} segments
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">{data.provenance_banner}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to={`/app/inspections${qs}`}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Upload Inspections
          </Link>
          <Link
            to={`/app/maintenance/queue${qs}`}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
          >
            Open Priority Queue
          </Link>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <Link
          to={`/app/maintenance/queue${buildQueryString({ severity: "High", awaiting_review: "true" })}`}
          className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-red-300 hover:shadow-md"
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-red-600" />
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>High Cases Awaiting Review</span>
            <span className="rounded-lg bg-red-50 p-1.5 text-red-600">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold tabular-nums text-slate-900">
              {kpis.high_awaiting_review}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">of {kpis.high_total} High total</span>
          </div>
          <div className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 group-hover:underline">
            <span>Review in queue</span>
            <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
          </div>
        </Link>

        <Link
          to={`/app/analytics/trends${qs}`}
          className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-blue-600" />
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Fresh 30d Forecast Coverage</span>
            <span className="rounded-lg bg-blue-50 p-1.5 text-blue-600">
              <CheckSquare className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold tabular-nums text-slate-900">
              {kpis.forecast_coverage_pct.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {kpis.fresh_forecast_count}/{kpis.total_segments} segments
            </span>
          </div>
          <div className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 group-hover:underline">
            <span>View corridor trend</span>
            <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
          </div>
        </Link>

        <Link
          to={`/app/maintenance/queue${buildQueryString({ forecast_status: "fresh" })}`}
          className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-md"
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-amber-500" />
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Forecasted Worsening (&gt;0.5 mm)</span>
            <span className="rounded-lg bg-amber-50 p-1.5 text-amber-600">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold tabular-nums text-slate-900">
              {kpis.worsening_segments_count}
            </span>
            <span className="text-xs text-slate-500">30-day horizon</span>
          </div>
          <div className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 group-hover:underline">
            <span>Inspect worsening segments</span>
            <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
          </div>
        </Link>

        <Link
          to={`/app/maintenance/work-orders${qs}`}
          className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-slate-400 hover:shadow-md"
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-slate-700" />
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Open Work Orders</span>
            <span className="rounded-lg bg-slate-100 p-1.5 text-slate-700">
              <Wrench className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold tabular-nums text-slate-900">
              {kpis.open_work_orders}
            </span>
            <span className="text-xs text-slate-500">Active interventions</span>
          </div>
          <div className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 group-hover:underline">
            <span>Manage work orders</span>
            <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
          </div>
        </Link>
      </div>

      {/* Interactive Chainage Twin + Severity Mix & Quick-Inspect */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Corridor Chainage Strip</h2>
              <p className="text-xs text-slate-500">
                Interactive 100 m track schematic. Hover for live telemetry or click to inspect below.
              </p>
            </div>
            {selectedSegId ? (
              <button
                type="button"
                onClick={() => navigate(`/app/segments/${selectedSegId}${qs}`)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
              >
                <span>Open Selected Segment</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          <ChainageStrip
            segments={data.chainage_strip}
            selectedSegmentId={selectedSegId}
            onSelect={(id) => setSelectedSegId(id)}
          />
        </section>

        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Corridor Severity Breakdown</h2>
            <p className="text-xs text-slate-500">Distribution across monitored segments</p>
            <div className="mt-2 h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={42}
                    outerRadius={66}
                    paddingAngle={3}
                    isAnimationActive={false}
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: unknown, name: string) => [`${val} segments`, name]} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {pieData.map((d) => (
                <div
                  key={d.name}
                  className="flex items-center justify-between rounded-md border border-slate-100 bg-slate-50 px-2.5 py-1.5"
                >
                  <span className="flex items-center gap-1.5 font-medium text-slate-700">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                    {d.name}
                  </span>
                  <span className="font-bold tabular-nums text-slate-900">{d.value}</span>
                </div>
              ))}
            </div>
          </div>

          {selectedNode ? (
            <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-slate-900">{selectedNode.segment_code}</span>
                <SeverityBadge grade={selectedNode.effective_grade} />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                <span>Latest: {formatMm(selectedNode.observed_longitudinal_mm)}</span>
                <span>30d Δ: {formatMm(selectedNode.forecasted_change_mm, true)}</span>
              </div>
              <Link
                to={`/app/segments/${selectedNode.segment_id}${qs}`}
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
              >
                <span>Open segment dossier</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          ) : null}
        </section>
      </div>

      {/* Prioritized Segment Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Top Prioritized Track Segments</h2>
            <p className="text-xs text-slate-500">
              Sorted by severity grade, fresh 30d forecasted worsening, traffic exposure, and segment code.
            </p>
          </div>
          <Link
            to={`/app/maintenance/queue${qs}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
          >
            <span>Full Priority Queue</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Segment</th>
                <th className="px-3 py-2.5">Chainage</th>
                <th className="px-3 py-2.5">Severity</th>
                <th className="px-3 py-2.5">Review Status</th>
                <th className="px-3 py-2.5 text-right">Latest Long.</th>
                <th className="px-3 py-2.5 text-right">30d Δ Forecast</th>
                <th className="px-3 py-2.5">Freshness</th>
                <th className="px-3 py-2.5">Observed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.priority_segments.map((row) => {
                const isHighlighted = selectedSegId === row.segment_id;
                return (
                  <tr
                    key={row.segment_id}
                    onClick={() => setSelectedSegId(row.segment_id)}
                    className={`cursor-pointer transition hover:bg-blue-50/40 ${
                      isHighlighted ? "bg-blue-50/80" : ""
                    }`}
                  >
                    <td className="px-4 py-2.5 font-mono font-semibold text-blue-700">
                      <Link
                        to={`/app/segments/${row.segment_id}${qs}`}
                        onClick={(e) => e.stopPropagation()}
                        className="hover:underline"
                      >
                        {row.segment_code}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-600">
                      {formatChainage(row.start_chainage_m, row.end_chainage_m)}
                    </td>
                    <td className="px-3 py-2.5">
                      <SeverityBadge grade={row.effective_grade} />
                    </td>
                    <td className="px-3 py-2.5">
                      <VerificationBadge status={row.verification_status} />
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                      {formatMm(row.observed_longitudinal_mm)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      <span
                        className={
                          (row.forecasted_change_mm ?? 0) > 0.5
                            ? "text-red-700"
                            : "text-slate-700"
                        }
                      >
                        {formatMm(row.forecasted_change_mm, true)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <ForecastStatusBadge status={row.forecast_status} />
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-600">
                      {formatUtcDate(row.observed_at)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
