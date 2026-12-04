import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SlidersHorizontal, Wrench } from "lucide-react";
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
  const [denseRows, setDenseRows] = useState(false);
  const [checkedIds, setCheckedIds] = useState<number[]>([]);
  const [bulkStatusMsg, setBulkStatusMsg] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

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
          <h1 className="text-xl font-bold tracking-tight text-[#F8FAFC]">Maintenance Priority Queue</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Displays condition-risk priority separately from verification priority, ordered by severity, 30-day deterioration, and traffic exposure.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/app/maintenance/simulator${buildQueryString()}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-950/50 px-3 py-1.5 text-xs font-semibold text-[#FACC15] hover:bg-sky-900/50"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Open Tamping Simulator</span>
          </Link>
          <div className="inline-flex rounded-lg border border-slate-800 bg-[#0F172A] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDenseRows(false)}
              className={`rounded-md px-2 py-1 font-medium ${!denseRows ? "bg-[#0284C7] text-white" : "text-slate-400"}`}
            >
              Comfortable
            </button>
            <button
              type="button"
              onClick={() => setDenseRows(true)}
              className={`rounded-md px-2 py-1 font-medium ${denseRows ? "bg-[#0284C7] text-white" : "text-slate-400"}`}
            >
              Compact
            </button>
          </div>
          <span className="rounded-full border border-slate-800 bg-[#0F172A] px-3 py-1 text-xs font-semibold tabular-nums text-slate-300 shadow-sm">
            {rows.length} ranked segments
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="grid gap-3 liquid-glass animate-fade-up rounded-2xl p-4 text-xs shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <label className="font-medium text-slate-300">
          Severity
          <select
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value);
              updateFilterParam("severity", e.target.value);
            }}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-2.5 py-1.5 text-xs"
          >
            <option value="">All grades</option>
            <option value="High">High</option>
            <option value="Moderate">Moderate</option>
            <option value="Low">Low</option>
            <option value="Normal">Normal</option>
          </select>
        </label>

        <label className="font-medium text-slate-300">
          Forecast Status
          <select
            value={forecastStatus}
            onChange={(e) => {
              setForecastStatus(e.target.value);
              updateFilterParam("forecast_status", e.target.value);
            }}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-2.5 py-1.5 text-xs"
          >
            <option value="">All statuses</option>
            <option value="fresh">Fresh (30d)</option>
            <option value="stale_repair">Stale (post-repair)</option>
            <option value="unavailable_insufficient_history">Unknown history</option>
          </select>
        </label>

        <label className="font-medium text-slate-300">
          Observed On/After (UTC)
          <input
            type="date"
            value={inspectedAfter}
            onChange={(e) => setInspectedAfter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs tabular-nums"
          />
        </label>

        <div className="flex items-end pb-1.5">
          <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-300">
            <input
              type="checkbox"
              checked={awaitingReview}
              onChange={(e) => {
                setAwaitingReview(e.target.checked);
                updateFilterParam("awaiting_review", e.target.checked ? "true" : "");
              }}
              className="rounded border-slate-700 text-[#FACC15]"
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

      {checkedIds.length > 0 || bulkStatusMsg ? (
        <div className="liquid-glass animate-fade-up flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-200">
            {checkedIds.length > 0 ? <span>{checkedIds.length} queued segment(s) selected</span> : null}
            {bulkStatusMsg ? <span className="text-emerald-400">{bulkStatusMsg}</span> : null}
          </div>
          <div className="flex items-center gap-2">
            {checkedIds.length > 0 && canManageWorkOrders ? (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={async () => {
                  const targets = rows.filter(
                    (item) => checkedIds.includes(item.segment_id) && !item.open_work_order_id
                  );
                  if (targets.length === 0) {
                    setBulkStatusMsg("Selected segments already have open work orders.");
                    return;
                  }
                  setBulkBusy(true);
                  let created = 0;
                  for (const item of targets) {
                    try {
                      await apiRequest<WorkOrder>("/work-orders", {
                        method: "POST",
                        body: JSON.stringify({
                          segment_id: item.segment_id,
                          title: `Corrective Geometry Maintenance — ${item.segment_code}`,
                          description: item.priority_reason,
                        }),
                      });
                      created += 1;
                    } catch {
                      // continue remaining items
                    }
                  }
                  setBulkBusy(false);
                  setCheckedIds([]);
                  setBulkStatusMsg(`Created ${created} work order(s).`);
                  queryClient.invalidateQueries({ queryKey: ["maintenance-queue"] });
                  queryClient.invalidateQueries({ queryKey: ["work-orders"] });
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0284C7] px-3 py-1.5 font-semibold text-white hover:bg-[#0369A1] disabled:opacity-50"
              >
                <Wrench className="h-3.5 w-3.5" />
                <span>{bulkBusy ? "Dispatching..." : "Bulk Create Work Orders"}</span>
              </button>
            ) : null}
            {checkedIds.length > 0 ? (
              <button
                type="button"
                onClick={() => setCheckedIds([])}
                className="text-slate-400 hover:text-[#F8FAFC]"
              >
                Clear
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {queueQuery.data ? (
        <div className="max-h-[560px] overflow-auto liquid-glass animate-fade-up rounded-2xl">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-slate-800 bg-[#080D16] text-[11px] font-semibold uppercase tracking-wider text-slate-400 shadow-sm">
              <tr>
                <th className="w-8 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Select all queued segments"
                    checked={rows.length > 0 && checkedIds.length === rows.length}
                    onChange={(e) =>
                      setCheckedIds(e.target.checked ? rows.map((r) => r.segment_id) : [])
                    }
                    className="rounded border-slate-700 text-[#FACC15]"
                  />
                </th>
                <th className="px-3 py-2.5">Rank</th>
                <th className="px-3 py-2.5">Segment ID</th>
                <th className="px-3 py-2.5">Condition Risk</th>
                <th className="px-3 py-2.5">Verification Priority</th>
                <th className="px-3 py-2.5 text-right">Deterioration (30d Δ)</th>
                <th className="px-3 py-2.5">Reason for Ranking</th>
                <th className="px-3 py-2.5">Recommended Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {rows.map((item, idx) => {
                const condPriority = deriveConditionRiskPriority(item.effective_grade, item.forecasted_change_mm);
                const verPriority = deriveVerificationPriority(item.verification_status, item.effective_grade);
                const padY = denseRows ? "py-1.5" : "py-2.5";
                const isChecked = checkedIds.includes(item.segment_id);
                return (
                  <tr key={item.segment_id} className="align-top hover:bg-slate-900/70">
                    <td className={`px-3 ${padY}`}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${item.segment_code}`}
                        checked={isChecked}
                        onChange={(e) =>
                          setCheckedIds((prev) =>
                            e.target.checked
                              ? [...prev, item.segment_id]
                              : prev.filter((id) => id !== item.segment_id)
                          )
                        }
                        className="rounded border-slate-700 text-[#FACC15]"
                      />
                    </td>
                    <td className={`px-3 ${padY} font-mono font-bold tabular-nums text-slate-400`}>#{idx + 1}</td>
                    <td className={`px-3 ${padY}`}>
                      <Link
                        to={`/app/segments/${item.segment_id}${buildQueryString()}`}
                        className="font-mono font-semibold text-[#FACC15] hover:underline"
                      >
                        {item.segment_code}
                      </Link>
                      <div className="text-[11px] tabular-nums text-slate-400">
                        {formatChainage(item.start_chainage_m, item.end_chainage_m)} · {formatUtcDate(item.observed_at)}
                      </div>
                    </td>
                    <td className={`px-3 ${padY}`}>
                      <div className="flex flex-col items-start gap-1">
                        <SeverityBadge grade={item.effective_grade} />
                        <span className="text-[11px] font-medium text-slate-400">{condPriority}</span>
                      </div>
                    </td>
                    <td className={`px-3 ${padY}`}>
                      <div className="flex flex-col items-start gap-1">
                        <VerificationBadge status={item.verification_status} />
                        <span className="text-[11px] text-slate-400">{verPriority}</span>
                      </div>
                    </td>
                    <td className={`px-3 ${padY} text-right`}>
                      <div className="font-semibold tabular-nums">
                        {formatMm(item.observed_longitudinal_mm)} → {formatMm(item.forecasted_change_mm, true)}
                      </div>
                      <div className="mt-1">
                        <ForecastStatusBadge status={item.forecast_status} />
                      </div>
                    </td>
                    <td className={`max-w-xs px-3 ${padY} text-[11px] leading-relaxed text-slate-400`}>
                      {item.priority_reason}
                    </td>
                    <td className={`px-3 ${padY}`}>
                      {item.open_work_order_id ? (
                        <Link
                          to={`/app/maintenance/work-orders/${item.open_work_order_id}${buildQueryString()}`}
                          className="inline-flex items-center rounded-md border border-sky-500/35 bg-sky-950/50 px-2.5 py-1 text-[11px] font-semibold text-[#FACC15]"
                        >
                          WO #{item.open_work_order_id} ({item.open_work_order_status})
                        </Link>
                      ) : canManageWorkOrders ? (
                        <button
                          type="button"
                          disabled={createWoMutation.isPending}
                          onClick={() => createWoMutation.mutate(item)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#0284C7] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0369A1] disabled:opacity-50"
                        >
                          <Wrench className="h-3 w-3" />
                          <span>Create Work Order</span>
                        </button>
                      ) : (
                        <Link
                          to={`/app/segments/${item.segment_id}${buildQueryString()}`}
                          className="text-[11px] font-semibold text-[#FACC15] hover:underline"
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
