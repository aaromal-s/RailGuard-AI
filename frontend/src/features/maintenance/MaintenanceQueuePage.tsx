import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Wrench } from "lucide-react";
import {
  apiRequest,
  ApiError,
  formatChainage,
  formatMm,
  formatUtcDate,
  type MaintenanceQueueItem,
  type WorkOrder,
} from "../../lib/api";
import { useAuth } from "../../app/AuthContext";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ErrorState, LoadingState } from "../../components/DataState";
import { SeverityBadge } from "../../components/SeverityBadge";
import { ForecastStatusBadge, VerificationBadge } from "../../components/StatusBadge";

export function MaintenanceQueuePage() {
  const { user } = useAuth();
  const { corridor, track, buildQueryString } = useWorkspaceFilters();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [severity, setSeverity] = useState(searchParams.get("severity") || "");
  const [awaitingReview, setAwaitingReview] = useState(searchParams.get("awaiting_review") === "true");
  const [forecastStatus, setForecastStatus] = useState(searchParams.get("forecast_status") || "");
  const [actionError, setActionError] = useState<string | null>(null);

  const qs = buildQueryString({
    severity: severity || undefined,
    awaiting_review: awaitingReview ? "true" : undefined,
    forecast_status: forecastStatus || undefined,
  });

  const queueQuery = useQuery({
    queryKey: ["maintenance-queue", corridor, track, severity, awaitingReview, forecastStatus],
    queryFn: () => apiRequest<MaintenanceQueueItem[]>(`/maintenance/queue${qs}`),
  });

  const createWoMutation = useMutation({
    mutationFn: (item: MaintenanceQueueItem) =>
      apiRequest<WorkOrder>("/work-orders", {
        method: "POST",
        body: JSON.stringify({
          segment_id: item.segment_id,
          title: `Corrective Geometry Maintenance — ${item.segment_code}`,
          description: item.priority_reason,
        }),
      }),
    onSuccess: (wo) => {
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ["maintenance-queue"] });
      queryClient.invalidateQueries({ queryKey: ["work-orders"] });
      navigate(`/app/maintenance/work-orders/${wo.id}${buildQueryString()}`);
    },
    onError: (err) => {
      setActionError(err instanceof ApiError ? err.message : "Could not create work order");
    },
  });

  const canManageWorkOrders = user?.role === "planner" || user?.role === "admin";

  const updateFilterParam = (key: string, val: string) => {
    const next = new URLSearchParams(searchParams);
    if (val) next.set(key, val);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Maintenance Priority Queue</h1>
          <p className="mt-0.5 text-xs text-slate-600">
            Ranked by verified/predicted severity, fresh 30-day forecasted worsening, traffic exposure, and segment code.
          </p>
        </div>
        {queueQuery.data ? (
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold tabular-nums text-slate-700 shadow-sm">
            {queueQuery.data.length} ranked segments
          </span>
        ) : null}
      </div>

      {/* Filters */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {["", "High", "Moderate", "Low", "Normal"].map((g) => (
            <button
              key={g || "all"}
              type="button"
              onClick={() => {
                setSeverity(g);
                updateFilterParam("severity", g);
              }}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                severity === g
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
              }`}
            >
              {g || "All Severities"}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 font-medium text-slate-700">
            <span>Severity</span>
            <select
              value={severity}
              onChange={(e) => {
                setSeverity(e.target.value);
                updateFilterParam("severity", e.target.value);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value="">All grades</option>
              <option value="High">High</option>
              <option value="Moderate">Moderate</option>
              <option value="Low">Low</option>
              <option value="Normal">Normal</option>
            </select>
          </label>

          <label className="flex items-center gap-2 font-medium text-slate-700">
            <span>Forecast status</span>
            <select
              value={forecastStatus}
              onChange={(e) => {
                setForecastStatus(e.target.value);
                updateFilterParam("forecast_status", e.target.value);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value="">All statuses</option>
              <option value="fresh">Fresh (30d)</option>
              <option value="stale_repair">Stale (post-repair)</option>
              <option value="unavailable_insufficient_history">Unknown history</option>
            </select>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={awaitingReview}
              onChange={(e) => {
                setAwaitingReview(e.target.checked);
                updateFilterParam("awaiting_review", e.target.checked ? "true" : "");
              }}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Awaiting inspector review only</span>
          </label>
        </div>
      </div>

      {actionError ? <ErrorState message={actionError} /> : null}
      {queueQuery.isLoading ? <LoadingState label="Computing ranked priority queue..." /> : null}
      {queueQuery.isError ? (
        <ErrorState message={(queueQuery.error as Error).message} onRetry={() => queueQuery.refetch()} />
      ) : null}

      {queueQuery.data ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Rank</th>
                <th className="px-3 py-2.5">Segment</th>
                <th className="px-3 py-2.5">Severity &amp; Review</th>
                <th className="px-3 py-2.5 text-right">Observed</th>
                <th className="px-3 py-2.5 text-right">30d Δ Forecast</th>
                <th className="px-3 py-2.5">Freshness</th>
                <th className="px-3 py-2.5 text-right">Exposure</th>
                <th className="px-3 py-2.5">Priority Evidence</th>
                <th className="px-3 py-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {queueQuery.data.map((item, idx) => (
                <tr key={item.segment_id} className="align-top transition hover:bg-blue-50/30">
                  <td className="px-3 py-2.5">
                    <span className="inline-flex h-6 w-7 items-center justify-center rounded bg-slate-100 font-mono text-[11px] font-bold tabular-nums text-slate-700">
                      #{idx + 1}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <Link
                      to={`/app/segments/${item.segment_id}${buildQueryString()}`}
                      className="font-mono font-semibold text-blue-700 hover:underline"
                    >
                      {item.segment_code}
                    </Link>
                    <div className="text-[11px] tabular-nums text-slate-500">
                      {formatChainage(item.start_chainage_m, item.end_chainage_m)} · {formatUtcDate(item.observed_at)}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-col items-start gap-1">
                      <SeverityBadge grade={item.effective_grade} />
                      <VerificationBadge status={item.verification_status} />
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                    {formatMm(item.observed_longitudinal_mm)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                    <span className={(item.forecasted_change_mm ?? 0) > 0.5 ? "text-red-700" : "text-slate-700"}>
                      {formatMm(item.forecasted_change_mm, true)}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <ForecastStatusBadge status={item.forecast_status} />
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                    {item.traffic_exposure_value !== null ? `${item.traffic_exposure_value.toFixed(1)}` : "—"}
                  </td>
                  <td className="max-w-xs px-3 py-2.5 text-[11px] leading-relaxed text-slate-600">
                    {item.priority_reason}
                  </td>
                  <td className="px-3 py-2.5">
                    {item.open_work_order_id ? (
                      <Link
                        to={`/app/maintenance/work-orders/${item.open_work_order_id}${buildQueryString()}`}
                        className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
                      >
                        WO #{item.open_work_order_id} ({item.open_work_order_status})
                      </Link>
                    ) : canManageWorkOrders ? (
                      <button
                        type="button"
                        disabled={createWoMutation.isPending}
                        onClick={() => createWoMutation.mutate(item)}
                        className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Wrench className="h-3 w-3" />
                        <span>Create Work Order</span>
                      </button>
                    ) : (
                      <Link
                        to={`/app/segments/${item.segment_id}${buildQueryString()}`}
                        className="text-[11px] font-semibold text-blue-600 hover:underline"
                      >
                        Inspect →
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
