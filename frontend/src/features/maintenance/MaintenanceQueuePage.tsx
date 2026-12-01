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

function deriveConditionRiskPriority(grade: string | null, changeMm: number | null): string {
  if (grade === "High") return "P1 — Immediate";
  if (grade === "Moderate" && (changeMm ?? 0) > 1.0) return "P2 — Elevated";
  if (grade === "Moderate") return "P2 — Scheduled";
  if (grade === "Low") return "P3 — Monitor";
  return "P4 — Routine";
}

function deriveVerificationPriority(verificationStatus: string, grade: string | null): string {
  if (verificationStatus === "verified") return "Verified";
  if (grade === "High") return "Urgent Inspector Review";
  return "Standard Review";
}

export function MaintenanceQueuePage() {
  const { user } = useAuth();
  const { corridor, track, buildQueryString } = useWorkspaceFilters();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [severity, setSeverity] = useState(searchParams.get("severity") || "");
  const [awaitingReview, setAwaitingReview] = useState(searchParams.get("awaiting_review") === "true");
  const [forecastStatus, setForecastStatus] = useState(searchParams.get("forecast_status") || "");
  const [inspectedAfter, setInspectedAfter] = useState("");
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

  const rows = (queueQuery.data || []).filter((item) => {
    if (!inspectedAfter || !item.observed_at) return true;
    return item.observed_at >= inspectedAfter;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Maintenance Priority Queue</h1>
          <p className="mt-0.5 text-xs text-slate-600">
            Displays condition-risk priority separately from verification priority, ordered by severity, 30-day deterioration, and traffic exposure.
          </p>
        </div>
        <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold tabular-nums text-slate-700 shadow-sm">
          {rows.length} ranked segments
        </span>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <label className="font-medium text-slate-700">
          Severity
          <select
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value);
              updateFilterParam("severity", e.target.value);
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">All grades</option>
            <option value="High">High</option>
            <option value="Moderate">Moderate</option>
            <option value="Low">Low</option>
            <option value="Normal">Normal</option>
          </select>
        </label>

        <label className="font-medium text-slate-700">
          Forecast Status
          <select
            value={forecastStatus}
            onChange={(e) => {
              setForecastStatus(e.target.value);
              updateFilterParam("forecast_status", e.target.value);
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">All statuses</option>
            <option value="fresh">Fresh (30d)</option>
            <option value="stale_repair">Stale (post-repair)</option>
            <option value="unavailable_insufficient_history">Unknown history</option>
          </select>
        </label>

        <label className="font-medium text-slate-700">
          Observed On/After (UTC)
          <input
            type="date"
            value={inspectedAfter}
            onChange={(e) => setInspectedAfter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
          />
        </label>

        <div className="flex items-end pb-1.5">
          <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={awaitingReview}
              onChange={(e) => {
                setAwaitingReview(e.target.checked);
                updateFilterParam("awaiting_review", e.target.checked ? "true" : "");
              }}
              className="rounded border-slate-300 text-[#2376E8]"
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
            <thead className="border-b border-slate-200 bg-[#F3F6FA] text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Rank</th>
                <th className="px-3 py-2.5">Segment ID</th>
                <th className="px-3 py-2.5">Condition Risk</th>
                <th className="px-3 py-2.5">Verification Priority</th>
                <th className="px-3 py-2.5 text-right">Deterioration (30d Δ)</th>
                <th className="px-3 py-2.5">Reason for Ranking</th>
                <th className="px-3 py-2.5">Recommended Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((item, idx) => {
                const condPriority = deriveConditionRiskPriority(item.effective_grade, item.forecasted_change_mm);
                const verPriority = deriveVerificationPriority(item.verification_status, item.effective_grade);
                return (
                  <tr key={item.segment_id} className="align-top hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono font-bold tabular-nums text-slate-600">#{idx + 1}</td>
                    <td className="px-3 py-2.5">
                      <Link
                        to={`/app/segments/${item.segment_id}${buildQueryString()}`}
                        className="font-mono font-semibold text-[#2376E8] hover:underline"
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
                        <span className="text-[11px] font-medium text-slate-600">{condPriority}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-col items-start gap-1">
                        <VerificationBadge status={item.verification_status} />
                        <span className="text-[11px] text-slate-600">{verPriority}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="font-semibold tabular-nums">
                        {formatMm(item.observed_longitudinal_mm)} → {formatMm(item.forecasted_change_mm, true)}
                      </div>
                      <div className="mt-1">
                        <ForecastStatusBadge status={item.forecast_status} />
                      </div>
                    </td>
                    <td className="max-w-xs px-3 py-2.5 text-[11px] leading-relaxed text-slate-600">
                      {item.priority_reason}
                    </td>
                    <td className="px-3 py-2.5">
                      {item.open_work_order_id ? (
                        <Link
                          to={`/app/maintenance/work-orders/${item.open_work_order_id}${buildQueryString()}`}
                          className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#2376E8]"
                        >
                          WO #{item.open_work_order_id} ({item.open_work_order_status})
                        </Link>
                      ) : canManageWorkOrders ? (
                        <button
                          type="button"
                          disabled={createWoMutation.isPending}
                          onClick={() => createWoMutation.mutate(item)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#2376E8] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1b64ca] disabled:opacity-50"
                        >
                          <Wrench className="h-3 w-3" />
                          <span>Create Work Order</span>
                        </button>
                      ) : (
                        <Link
                          to={`/app/segments/${item.segment_id}${buildQueryString()}`}
                          className="text-[11px] font-semibold text-[#2376E8] hover:underline"
                        >
                          Review Segment →
                        </Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
