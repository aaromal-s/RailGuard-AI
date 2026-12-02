import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Download, Loader2 } from "lucide-react";
import { apiRequest, formatUtcDate, type InspectionImport } from "../../lib/api";
import { useAuth } from "../../app/AuthContext";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ErrorState, LoadingState } from "../../components/DataState";

export function ImportDetailPage() {
  const { importId } = useParams<{ importId: string }>();
  const id = Number(importId);
  const { user } = useAuth();
  const { buildQueryString } = useWorkspaceFilters();
  const queryClient = useQueryClient();
  const [issueFilter, setIssueFilter] = useState<"all" | "error" | "warning" | "duplicate">("all");

  const importQuery = useQuery({
    queryKey: ["inspection-import", id],
    queryFn: () => apiRequest<InspectionImport>(`/inspection-imports/${id}`),
    enabled: Number.isFinite(id),
    refetchInterval: (query) => {
      const imp = query.state.data;
      if (!imp || imp.status !== "committed") return false;
      const pending = (imp.scoring_progress?.pending || 0) + (imp.scoring_progress?.leased || 0);
      return pending > 0 ? 1500 : false;
    },
  });

  const commitMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/inspection-imports/${id}/commit`, {
        method: "POST",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inspection-import", id] });
      queryClient.invalidateQueries({ queryKey: ["inspection-imports"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["segments"] });
      queryClient.invalidateQueries({ queryKey: ["maintenance-queue"] });
    },
  });

  if (importQuery.isLoading) return <LoadingState label="Loading staged import batch..." />;
  if (importQuery.isError) {
    return <ErrorState message={(importQuery.error as Error).message} onRetry={() => importQuery.refetch()} />;
  }

  const imp = importQuery.data!;
  const canCommit = (user?.role === "inspector" || user?.role === "admin") && imp.status === "staged";
  const progress = imp.scoring_progress || {};
  const totalJobs = progress.total || 0;
  const completedJobs = progress.completed || 0;
  const scoringInProgress =
    imp.status === "committed" && (progress.pending || 0) + (progress.leased || 0) > 0;
  const pctDone = totalJobs > 0 ? Math.round((completedJobs / totalJobs) * 100) : imp.status === "committed" ? 100 : 0;

  const filteredIssues =
    issueFilter === "all" ? imp.issues : imp.issues.filter((i) => i.severity === issueFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <Link
            to={`/app/inspections${buildQueryString()}`}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900/70 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800/80"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>All Imports</span>
          </Link>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-100">
              Import #{imp.id} · {imp.filename}
            </h1>
            <p className="text-xs text-slate-400 tabular-nums">
              Staged {formatUtcDate(imp.created_at, true)} · Status: <strong>{imp.status}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {imp.issues.length > 0 ? (
            <a
              href={`/api/v1/inspection-imports/${imp.id}/errors.csv`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0D1424] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-900/70"
            >
              <Download className="h-3.5 w-3.5 text-blue-600" />
              <span>Download Error &amp; Warning CSV</span>
            </a>
          ) : null}
          {canCommit ? (
            <button
              type="button"
              onClick={() => commitMutation.mutate()}
              disabled={commitMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                {commitMutation.isPending
                  ? "Committing..."
                  : `Commit ${imp.accepted_rows} Accepted Row(s)`}
              </span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Pipeline Stepper */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-[#0D1424] p-3 text-xs sm:grid-cols-4">
        {[
          { step: "1. Upload & Validate", done: true },
          { step: "2. Review Preview", done: true },
          { step: "3. Commit Accepted", done: imp.status === "committed" },
          { step: "4. Worker Scoring", done: imp.status === "committed" && !scoringInProgress },
        ].map((st) => (
          <div
            key={st.step}
            className={`flex items-center gap-2 rounded-lg px-3 py-2 font-semibold ${
              st.done ? "bg-emerald-950/45 text-emerald-300" : "bg-slate-900/70 text-slate-400"
            }`}
          >
            <CheckCircle2 className={`h-4 w-4 ${st.done ? "text-emerald-600" : "text-slate-300"}`} />
            <span>{st.step}</span>
          </div>
        ))}
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-3.5 shadow-sm">
          <div className="text-[11px] text-slate-400">Total Rows</div>
          <div className="mt-1 text-xl font-extrabold tabular-nums">{imp.total_rows}</div>
        </div>
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/45 p-3.5 shadow-sm">
          <div className="text-[11px] text-emerald-400">Accepted</div>
          <div className="mt-1 text-xl font-extrabold tabular-nums text-emerald-300">{imp.accepted_rows}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-3.5 shadow-sm">
          <div className="text-[11px] text-slate-400">Duplicates (Skipped)</div>
          <div className="mt-1 text-xl font-extrabold tabular-nums">{imp.duplicate_rows}</div>
        </div>
        <div className="rounded-xl border border-amber-500/35 bg-amber-950/45 p-3.5 shadow-sm">
          <div className="text-[11px] text-amber-300">Warnings (Flagged)</div>
          <div className="mt-1 text-xl font-extrabold tabular-nums text-amber-300">{imp.warning_rows}</div>
        </div>
        <div className="rounded-xl border border-red-500/35 bg-red-950/50 p-3.5 shadow-sm">
          <div className="text-[11px] text-red-400">Errors (Rejected)</div>
          <div className="mt-1 text-xl font-extrabold tabular-nums text-red-300">{imp.error_rows}</div>
        </div>
      </div>

      {/* Scoring Worker Status */}
      {imp.status === "committed" ? (
        <div className="space-y-2 rounded-xl border border-sky-500/35 bg-sky-950/50 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold text-blue-950">
              {scoringInProgress ? (
                <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              )}
              <span>
                {scoringInProgress
                  ? "Worker is scoring committed inspections..."
                  : "Scoring queue complete for committed rows."}
              </span>
            </div>
            <div className="flex items-center gap-3 tabular-nums text-slate-300">
              <span>Total jobs: {progress.total ?? 0}</span>
              <span>Completed: {progress.completed ?? 0}</span>
              <span>Pending/Leased: {(progress.pending ?? 0) + (progress.leased ?? 0)}</span>
              <span>Failed: {progress.failed ?? 0}</span>
            </div>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200/60">
            <div
              className="h-full rounded-full bg-blue-600 transition-all duration-300"
              style={{ width: `${pctDone}%` }}
            />
          </div>
        </div>
      ) : null}

      {/* Validation Issues Table */}
      {imp.issues.length > 0 ? (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0D1424] shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
            <h2 className="text-sm font-bold text-slate-100">Validation Errors, Warnings &amp; Duplicates</h2>
            <div className="flex gap-1.5 text-[11px]">
              {(["all", "error", "warning", "duplicate"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setIssueFilter(f)}
                  className={`rounded-full px-2.5 py-0.5 font-semibold capitalize transition ${
                    issueFilter === f
                      ? "bg-slate-900 text-white"
                      : "border border-slate-800 bg-slate-900/70 text-slate-400 hover:bg-slate-800/80"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-2">CSV Row #</th>
                  <th className="px-3 py-2">Source Record ID</th>
                  <th className="px-3 py-2">Severity</th>
                  <th className="px-3 py-2">Field</th>
                  <th className="px-3 py-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredIssues.map((iss, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-2 font-semibold tabular-nums">{iss.row_number}</td>
                    <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-slate-300">
                      {iss.source_record_id || "—"}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          iss.severity === "error"
                            ? "border-red-500/35 bg-red-950/50 text-red-300"
                            : iss.severity === "warning"
                            ? "border-amber-500/35 bg-amber-950/45 text-amber-300"
                            : "border-slate-800 bg-slate-800/80 text-slate-300"
                        }`}
                      >
                        {iss.severity}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-200">{iss.field}</td>
                    <td className="px-3 py-2 text-slate-300">{iss.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Row Preview */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0D1424] shadow-sm">
        <div className="border-b border-slate-800 px-4 py-3">
          <h2 className="text-sm font-bold text-slate-100">Row Preview</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2">Row #</th>
                <th className="px-3 py-2">Source Record ID</th>
                <th className="px-3 py-2">Segment</th>
                <th className="px-3 py-2 text-right">Longitudinal (mm)</th>
                <th className="px-3 py-2">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {imp.preview_rows.map((r) => (
                <tr key={r.row_number}>
                  <td className="px-4 py-2 tabular-nums">{r.row_number}</td>
                  <td className="px-3 py-2 font-mono text-[11px] tabular-nums">{r.source_record_id || "—"}</td>
                  <td className="px-3 py-2 font-mono text-[11px]">{r.segment_code || "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.longitudinal_level_abs_max_mm || "—"}</td>
                  <td className="px-3 py-2 font-semibold">{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
