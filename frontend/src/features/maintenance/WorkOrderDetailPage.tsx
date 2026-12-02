import React, { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { apiRequest, ApiError, formatUtcDate, type WorkOrder } from "../../lib/api";
import { useAuth } from "../../app/AuthContext";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ErrorState, LoadingState } from "../../components/DataState";
import { SeverityBadge } from "../../components/SeverityBadge";
import { WorkOrderStatusBadge } from "../../components/StatusBadge";

interface WorkOrdersListMeta {
  assignable_users: Array<{ id: number; full_name: string; role: string }>;
}

const STAGES: Array<WorkOrder["status"]> = ["Open", "Assigned", "In Progress", "Closed"];

export function WorkOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const woId = Number(id);
  const { user } = useAuth();
  const { buildQueryString } = useWorkspaceFilters();
  const queryClient = useQueryClient();

  const [assigneeId, setAssigneeId] = useState<string>("");
  const [completionNotes, setCompletionNotes] = useState("");
  const [geometryChanged, setGeometryChanged] = useState(true);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const woQuery = useQuery({
    queryKey: ["work-order", woId],
    queryFn: () => apiRequest<WorkOrder>(`/work-orders/${woId}`),
    enabled: Number.isFinite(woId),
  });

  const usersMetaQuery = useQuery({
    queryKey: ["work-orders-meta"],
    queryFn: () => apiRequest<WorkOrdersListMeta>("/work-orders?page=1&page_size=1"),
  });

  const patchMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiRequest<WorkOrder>(`/work-orders/${woId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setErrMsg(null);
      queryClient.invalidateQueries({ queryKey: ["work-order", woId] });
      queryClient.invalidateQueries({ queryKey: ["work-orders"] });
      queryClient.invalidateQueries({ queryKey: ["maintenance-queue"] });
      queryClient.invalidateQueries({ queryKey: ["segment-detail"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err) => {
      setErrMsg(err instanceof ApiError ? err.message : "Failed to update work order");
    },
  });

  if (woQuery.isLoading) return <LoadingState label="Loading work order..." />;
  if (woQuery.isError) {
    return <ErrorState message={(woQuery.error as Error).message} onRetry={() => woQuery.refetch()} />;
  }

  const wo = woQuery.data!;
  const canManage = user?.role === "planner" || user?.role === "admin";
  const assignableUsers = usersMetaQuery.data?.assignable_users || [];
  const currentStageIdx = STAGES.indexOf(wo.status);

  const handleAssign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigneeId) return;
    patchMutation.mutate({
      assigned_to_id: Number(assigneeId),
      status: wo.status === "Open" ? "Assigned" : wo.status,
      note: "Assigned maintenance owner",
    });
  };

  const handleClose = (e: React.FormEvent) => {
    e.preventDefault();
    patchMutation.mutate({
      status: "Closed",
      completion_notes: completionNotes,
      geometry_changed: geometryChanged,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <Link
            to={`/app/maintenance/work-orders${buildQueryString()}`}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900/70 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800/80"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Work Orders</span>
          </Link>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-100">
              Work Order #{wo.id} · {wo.title}
            </h1>
            <p className="text-xs text-slate-400">
              Segment{" "}
              <Link
                to={`/app/segments/${wo.segment_id}${buildQueryString()}`}
                className="font-mono font-semibold text-blue-700 hover:underline"
              >
                {wo.segment_code}
              </Link>{" "}
              · Policy {wo.policy_version}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <SeverityBadge grade={wo.priority_grade_snapshot} />
          <WorkOrderStatusBadge status={wo.status} />
        </div>
      </div>

      {/* Lifecycle Stepper */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-[#0D1424] p-3 text-xs sm:grid-cols-4">
        {STAGES.map((stage, idx) => {
          const reached = idx <= currentStageIdx;
          return (
            <div
              key={stage}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 font-semibold ${
                reached ? "bg-sky-950/50 text-blue-900" : "bg-slate-900/70 text-slate-400"
              }`}
            >
              <CheckCircle2 className={`h-4 w-4 ${reached ? "text-blue-600" : "text-slate-300"}`} />
              <span>{stage}</span>
            </div>
          );
        })}
      </div>

      {errMsg ? <ErrorState message={errMsg} /> : null}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Linked Evidence & Lifecycle Actions */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 text-xs shadow-sm">
            <h2 className="text-sm font-bold text-slate-100">Assessment &amp; Policy Snapshot</h2>
            <p className="mt-2 rounded-lg bg-slate-900/70 p-2.5 text-slate-300">{wo.priority_reason_snapshot}</p>
            <dl className="mt-3 grid gap-2 border-t border-slate-800/80 pt-3 sm:grid-cols-2">
              <div>
                <dt className="text-slate-400">Requested by</dt>
                <dd className="font-semibold text-slate-100">{wo.requested_by_name}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Assigned owner</dt>
                <dd className="font-semibold text-slate-100">{wo.assigned_to_name || "Unassigned"}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Assessment ID</dt>
                <dd className="font-mono tabular-nums text-slate-100">{wo.assessment_id ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Closed at (UTC)</dt>
                <dd className="tabular-nums text-slate-100">{formatUtcDate(wo.closed_at, true)}</dd>
              </div>
            </dl>
            {wo.completion_notes ? (
              <div className="mt-3 rounded-lg border border-emerald-500/35 bg-emerald-950/45 p-3">
                <div className="font-semibold text-emerald-300">
                  Completion Notes ({wo.geometry_changed ? "Geometry Changed — Pre-Repair Forecast Stale" : "Non-Geometry Work"})
                </div>
                <p className="mt-1 text-emerald-300">{wo.completion_notes}</p>
              </div>
            ) : null}
          </div>

          {canManage && wo.status !== "Closed" ? (
            <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0D1424] p-4 text-xs shadow-sm">
              <h2 className="text-sm font-bold text-slate-100">Planner Workflow Controls</h2>

              <form onSubmit={handleAssign} className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Assign owner"
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="rounded-md border border-slate-700 bg-[#0D1424] px-2.5 py-1.5 text-xs"
                >
                  <option value="">Select owner...</option>
                  {assignableUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.role})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={!assigneeId || patchMutation.isPending}
                  className="rounded-md border border-slate-700 bg-slate-800/80 px-3 py-1.5 font-semibold text-slate-200 hover:bg-slate-700/70 disabled:opacity-50"
                >
                  Assign Owner
                </button>
                {wo.status !== "In Progress" ? (
                  <button
                    type="button"
                    disabled={patchMutation.isPending}
                    onClick={() => patchMutation.mutate({ status: "In Progress", note: "Field crew dispatched" })}
                    className="rounded-md border border-sky-500/35 bg-sky-950/50 px-3 py-1.5 font-semibold text-sky-300 hover:bg-sky-900/60"
                  >
                    Mark In Progress
                  </button>
                ) : null}
              </form>

              <form onSubmit={handleClose} className="space-y-3 border-t border-slate-800/80 pt-3">
                <div className="font-semibold text-slate-200">Close Work Order &amp; Record Maintenance Event</div>
                <textarea
                  required
                  rows={2}
                  value={completionNotes}
                  onChange={(e) => setCompletionNotes(e.target.value)}
                  placeholder="Describe work performed (e.g. Mechanized tamping 100 m completed, ballast dressed)..."
                  className="w-full rounded-md border border-slate-700 px-2.5 py-1.5 text-xs"
                />
                <label className="flex items-center gap-2 font-medium text-slate-300">
                  <input
                    type="checkbox"
                    checked={geometryChanged}
                    onChange={(e) => setGeometryChanged(e.target.checked)}
                    className="rounded border-slate-700 text-blue-600"
                  />
                  <span>Geometry changed by this repair (marks pre-repair forecast stale until next run)</span>
                </label>
                <button
                  type="submit"
                  disabled={patchMutation.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Close Work Order</span>
                </button>
              </form>
            </div>
          ) : null}
        </div>

        {/* Right: Status History Timeline */}
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm lg:col-span-5">
          <h2 className="text-sm font-bold text-slate-100">Status Transition History</h2>
          <ol className="mt-3 space-y-3 border-l-2 border-sky-500/35 pl-4 text-xs">
            {wo.events.map((ev) => (
              <li key={ev.id} className="relative rounded-lg border border-slate-800/80 bg-slate-900/70 p-3">
                <span className="absolute -left-[22px] top-3.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-blue-600" />
                <div className="flex items-center justify-between font-semibold text-slate-100">
                  <span>
                    {ev.from_status ? `${ev.from_status} → ` : ""}
                    {ev.to_status}
                  </span>
                  <span className="text-[11px] font-normal tabular-nums text-slate-400">
                    {formatUtcDate(ev.created_at, true)}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">Actor: {ev.actor_name}</div>
                {ev.note ? <p className="mt-1 text-slate-300">{ev.note}</p> : null}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
