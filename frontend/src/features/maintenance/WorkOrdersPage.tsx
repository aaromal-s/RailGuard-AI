import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { LayoutGrid, List } from "lucide-react";
import { apiRequest, formatUtcDate, type WorkOrder } from "../../lib/api";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ErrorState, LoadingState } from "../../components/DataState";
import { SeverityBadge } from "../../components/SeverityBadge";
import { WorkOrderStatusBadge } from "../../components/StatusBadge";

interface WorkOrdersListResponse {
  items: WorkOrder[];
  total: number;
  page: number;
  page_size: number;
}

const COLUMNS: Array<WorkOrder["status"]> = ["Open", "Assigned", "In Progress", "Closed"];

export function WorkOrdersPage() {
  const { corridor, track, buildQueryString } = useWorkspaceFilters();
  const [statusFilter, setStatusFilter] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "board">("table");
  const [page, setPage] = useState(1);

  const qs = buildQueryString({
    status: statusFilter || undefined,
    page: String(page),
    page_size: viewMode === "board" ? "50" : "15",
  });

  const wosQuery = useQuery({
    queryKey: ["work-orders", corridor, track, statusFilter, page, viewMode],
    queryFn: () => apiRequest<WorkOrdersListResponse>(`/work-orders${qs}`),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100">Maintenance Work Orders</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Track Open → Assigned → In Progress → Closed interventions linked to assessment &amp; policy snapshots.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-700 bg-[#0D1424] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                viewMode === "table" ? "bg-slate-900 text-white" : "text-slate-400 hover:text-slate-100"
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>Table</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                viewMode === "board" ? "bg-slate-900 text-white" : "text-slate-400 hover:text-slate-100"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Board</span>
            </button>
          </div>

          <select
            aria-label="Work order status filter"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-700 bg-[#0D1424] px-3 py-1.5 text-xs font-medium text-slate-200 shadow-sm"
          >
            <option value="">All statuses</option>
            <option value="Open">Open</option>
            <option value="Assigned">Assigned</option>
            <option value="In Progress">In Progress</option>
            <option value="Closed">Closed</option>
          </select>
        </div>
      </div>

      {wosQuery.isLoading ? <LoadingState label="Loading work orders..." /> : null}
      {wosQuery.isError ? (
        <ErrorState message={(wosQuery.error as Error).message} onRetry={() => wosQuery.refetch()} />
      ) : null}

      {wosQuery.data && viewMode === "board" ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((colStatus) => {
            const colItems = wosQuery.data.items.filter((w) => w.status === colStatus);
            return (
              <div key={colStatus} className="rounded-xl border border-slate-800 bg-slate-800/80 p-3">
                <div className="mb-2.5 flex items-center justify-between">
                  <WorkOrderStatusBadge status={colStatus} />
                  <span className="font-mono text-xs font-bold tabular-nums text-slate-400">
                    {colItems.length}
                  </span>
                </div>
                <div className="space-y-2.5">
                  {colItems.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-700 bg-slate-900/80 p-4 text-center text-[11px] text-slate-400">
                      Empty
                    </div>
                  ) : (
                    colItems.map((wo) => (
                      <Link
                        key={wo.id}
                        to={`/app/maintenance/work-orders/${wo.id}${buildQueryString()}`}
                        className="block rounded-lg border border-slate-800 bg-[#0D1424] p-3 shadow-sm transition hover:border-sky-500/35 hover:shadow"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-bold text-blue-700">#{wo.id}</span>
                          <SeverityBadge grade={wo.priority_grade_snapshot} />
                        </div>
                        <div className="mt-1.5 text-xs font-semibold text-slate-100">{wo.title}</div>
                        <div className="mt-1 font-mono text-[11px] text-slate-400">{wo.segment_code}</div>
                        <div className="mt-2 flex items-center justify-between border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
                          <span>{wo.assigned_to_name || "Unassigned"}</span>
                          <span className="tabular-nums">{formatUtcDate(wo.updated_at)}</span>
                        </div>
                      </Link>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {wosQuery.data && viewMode === "table" ? (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0D1424] shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">WO #</th>
                  <th className="px-3 py-2.5">Segment</th>
                  <th className="px-3 py-2.5">Title</th>
                  <th className="px-3 py-2.5">Grade Snapshot</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Owner</th>
                  <th className="px-3 py-2.5">Updated (UTC)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {wosQuery.data.items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                      No work orders match the current filters.
                    </td>
                  </tr>
                ) : (
                  wosQuery.data.items.map((wo) => (
                    <tr key={wo.id} className="hover:bg-slate-900/70">
                      <td className="px-4 py-2.5 font-mono font-semibold text-blue-700">
                        <Link
                          to={`/app/maintenance/work-orders/${wo.id}${buildQueryString()}`}
                          className="hover:underline"
                        >
                          #{wo.id}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 font-mono font-medium">
                        <Link
                          to={`/app/segments/${wo.segment_id}${buildQueryString()}`}
                          className="text-slate-200 hover:underline"
                        >
                          {wo.segment_code}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-100">{wo.title}</td>
                      <td className="px-3 py-2.5">
                        <SeverityBadge grade={wo.priority_grade_snapshot} />
                      </td>
                      <td className="px-3 py-2.5">
                        <WorkOrderStatusBadge status={wo.status} />
                      </td>
                      <td className="px-3 py-2.5 text-slate-300">{wo.assigned_to_name || "Unassigned"}</td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-400">
                        {formatUtcDate(wo.updated_at, true)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-800 px-4 py-2.5 text-xs text-slate-400">
            <span className="tabular-nums">Total: {wosQuery.data.total}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-slate-700 px-2.5 py-1 disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page * 15 >= wosQuery.data.total}
                onClick={() => setPage((p) => p + 1)}
                className="rounded border border-slate-700 px-2.5 py-1 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
