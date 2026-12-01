import React, { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, CheckCircle2, RefreshCw } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  apiRequest,
  ApiError,
  formatChainage,
  formatMm,
  formatUtcDate,
  type SegmentSummary,
  type SeverityGrade,
  type ShapExplanation,
} from "../../lib/api";
import { useAuth } from "../../app/AuthContext";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ErrorState, LoadingState } from "../../components/DataState";
import { SeverityBadge } from "../../components/SeverityBadge";
import { ForecastStatusBadge, VerificationBadge } from "../../components/StatusBadge";

interface SegmentDetailResponse {
  segment: SegmentSummary;
  maintenance_events: Array<{
    id: number;
    activity_type: string;
    geometry_changed: boolean;
    completed_at: string;
    available_at: string;
    notes: string | null;
    work_order_id: number | null;
  }>;
  maintenance_coverages: Array<{
    id: number;
    covered_from: string;
    covered_to: string;
    known_from: string;
    source_note: string | null;
  }>;
  open_work_orders: Array<{
    id: number;
    title: string;
    status: string;
    priority_grade_snapshot: string;
    created_at: string;
  }>;
}

interface HistoryResponse {
  items: Array<{
    inspection_id: number;
    source_system: string;
    source_record_id: string;
    observed_at: string;
    available_at: string;
    measurement_basis: string;
    segment_length_m: number;
    quality_status: string;
    quality_flags: string[];
    gauge_deviation_mm: number | null;
    longitudinal_level_abs_max_mm: number;
    alignment_deviation_mm: number | null;
    cross_level_mm: number | null;
    twist_mm: number | null;
    twist_base_m: number | null;
    predicted_grade: string | null;
    verified_grade: string | null;
    forecast_longitudinal_mm: number | null;
    forecasted_change_mm: number | null;
    forecast_status: string | null;
    reviews: Array<{
      id: number;
      grade: string;
      is_correction: boolean;
      correction_reason: string | null;
      reviewer_name: string;
      reviewed_at: string;
    }>;
  }>;
  total: number;
  page: number;
  page_size: number;
}

export function SegmentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const segmentId = Number(id);
  const { user } = useAuth();
  const { buildQueryString } = useWorkspaceFilters();
  const queryClient = useQueryClient();

  const [historyPage, setHistoryPage] = useState(1);
  const [reviewGrade, setReviewGrade] = useState<SeverityGrade>("High");
  const [correctionReason, setCorrectionReason] = useState("");
  const [reviewMsg, setReviewMsg] = useState<string | null>(null);
  const [reviewErr, setReviewErr] = useState<string | null>(null);
  const [reinspReason, setReinspReason] = useState("");
  const [reinspMsg, setReinspMsg] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ["segment-detail", segmentId],
    queryFn: () => apiRequest<SegmentDetailResponse>(`/segments/${segmentId}`),
    enabled: Number.isFinite(segmentId),
  });

  const historyQuery = useQuery({
    queryKey: ["segment-history", segmentId, historyPage],
    queryFn: () =>
      apiRequest<HistoryResponse>(`/segments/${segmentId}/history?page=${historyPage}&page_size=10`),
    enabled: Number.isFinite(segmentId),
  });

  const chartHistoryQuery = useQuery({
    queryKey: ["segment-history-chart", segmentId],
    queryFn: () => apiRequest<HistoryResponse>(`/segments/${segmentId}/history?page=1&page_size=30`),
    enabled: Number.isFinite(segmentId),
  });

  const reviewMutation = useMutation({
    mutationFn: async (inspectionId: number) =>
      apiRequest(`/inspections/${inspectionId}/reviews`, {
        method: "POST",
        body: JSON.stringify({
          grade: reviewGrade,
          correction_reason: correctionReason || null,
        }),
      }),
    onSuccess: () => {
      setReviewErr(null);
      setReviewMsg("Severity review recorded and priority queue refreshed.");
      setCorrectionReason("");
      queryClient.invalidateQueries({ queryKey: ["segment-detail", segmentId] });
      queryClient.invalidateQueries({ queryKey: ["segment-history", segmentId] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["maintenance-queue"] });
    },
    onError: (err) => {
      setReviewMsg(null);
      setReviewErr(err instanceof ApiError ? err.message : "Failed to submit review");
    },
  });

  const reinspectionMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/segments/${segmentId}/request-reinspection`, {
        method: "POST",
        body: JSON.stringify({ reason: reinspReason || "Stale or insufficient forecast evidence" }),
      }),
    onSuccess: () => {
      setReinspMsg("Reinspection request logged in audit trail.");
      setReinspReason("");
    },
  });

  const trajectoryData = useMemo(() => {
    const seg = detailQuery.data?.segment;
    const histItems = [...(chartHistoryQuery.data?.items || [])].reverse();
    const pts = histItems.map((h) => ({
      date: h.observed_at.slice(0, 10),
      observed: h.longitudinal_level_abs_max_mm,
      forecast: null as number | null,
    }));
    if (
      seg?.latest.forecast_status === "fresh" &&
      seg.latest.forecast_longitudinal_mm !== null &&
      seg.latest.forecast_target_date &&
      pts.length > 0
    ) {
      pts[pts.length - 1].forecast = pts[pts.length - 1].observed;
      pts.push({
        date: `${seg.latest.forecast_target_date.slice(0, 10)} (+30d)`,
        observed: null as unknown as number,
        forecast: seg.latest.forecast_longitudinal_mm,
      });
    }
    return pts;
  }, [chartHistoryQuery.data, detailQuery.data]);

  if (detailQuery.isLoading) return <LoadingState label="Loading segment dossier..." />;
  if (detailQuery.isError) {
    return <ErrorState message={(detailQuery.error as Error).message} onRetry={() => detailQuery.refetch()} />;
  }

  const { segment, maintenance_events, maintenance_coverages, open_work_orders } = detailQuery.data!;
  const latest = segment.latest;
  const shapData = latest.shap_explanation as ShapExplanation;
  const latestInsp = historyQuery.data?.items?.[0];
  const canReview = user?.role === "inspector" || user?.role === "admin";
  const needsCorrectionReason =
    latest.predicted_grade !== null && reviewGrade !== latest.predicted_grade;

  const maxAbsShap = Math.max(
    0.05,
    ...((shapData?.drivers || []).map((d) => Math.abs(d.contribution)))
  );

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!latest.inspection_id) return;
    reviewMutation.mutate(latest.inspection_id);
  };

  return (
    <div className="space-y-5">
      {/* Segment Dossier Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <Link
            to={`/app/network${buildQueryString()}`}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Network</span>
          </Link>
          <div>
            <h1 className="font-mono text-xl font-extrabold tracking-tight text-slate-900">
              {segment.segment_code}
            </h1>
            <p className="text-xs text-slate-600 tabular-nums">
              {segment.corridor_code} · Track {segment.track_code} · Chainage{" "}
              {formatChainage(segment.start_chainage_m, segment.end_chainage_m)} · {segment.track_type} · Exposure{" "}
              {segment.traffic_exposure_value ?? "—"} {segment.traffic_exposure_unit || ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SeverityBadge grade={latest.effective_grade} />
          <VerificationBadge status={latest.verification_status} />
          <ForecastStatusBadge status={latest.forecast_status} />
        </div>
      </div>

      {/* Top 3 Question Cards */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Current Severity</div>
          <div className="mt-2 flex items-center gap-2">
            <SeverityBadge grade={latest.effective_grade} />
            {latest.verified_grade && latest.verified_grade !== latest.predicted_grade ? (
              <span className="text-xs text-slate-500">
                (Model predicted: <strong>{latest.predicted_grade}</strong>)
              </span>
            ) : null}
          </div>
          <dl className="mt-3 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-500">Model version</dt>
              <dd className="font-mono font-semibold text-slate-800">{latest.model_version_tag || "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Observed (UTC)</dt>
              <dd className="tabular-nums text-slate-800">{formatUtcDate(latest.observed_at, true)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Basis / Length</dt>
              <dd className="text-slate-800">
                {latest.measurement_basis || "—"} ({latest.segment_length_m ?? "—"} m)
              </dd>
            </div>
          </dl>
          {Object.keys(latest.class_probabilities || {}).length > 0 ? (
            <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5">
              <div className="text-[11px] font-semibold text-slate-500">Class Probability Estimates</div>
              {["High", "Moderate", "Low", "Normal"].map((cls) => {
                const p = latest.class_probabilities[cls] ?? 0;
                const barColor =
                  cls === "High"
                    ? "bg-red-600"
                    : cls === "Moderate"
                    ? "bg-amber-500"
                    : cls === "Low"
                    ? "bg-blue-600"
                    : "bg-slate-400";
                return (
                  <div key={cls} className="flex items-center gap-2 text-[11px]">
                    <span className="w-16 font-medium text-slate-600">{cls}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.round(p * 100)}%` }} />
                    </div>
                    <span className="w-10 text-right font-semibold tabular-nums text-slate-700">
                      {(p * 100).toFixed(0)}%
                    </span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Future Condition ({latest.horizon_days || 30}-Day Horizon)
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2.5">
            <div>
              <div className="text-[10px] text-slate-500">Latest</div>
              <div className="text-base font-extrabold tabular-nums text-slate-900">
                {formatMm(latest.observed_longitudinal_mm)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">Forecast</div>
              <div className="text-base font-extrabold tabular-nums text-blue-700">
                {formatMm(latest.forecast_longitudinal_mm)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">30d Delta</div>
              <div
                className={`text-base font-extrabold tabular-nums ${
                  (latest.forecasted_change_mm ?? 0) > 0 ? "text-amber-700" : "text-slate-700"
                }`}
              >
                {formatMm(latest.forecasted_change_mm, true)}
              </div>
            </div>
          </div>
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs text-slate-700">
            <div className="font-semibold">Target date: {formatUtcDate(latest.forecast_target_date)}</div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600">{latest.forecast_status_reason}</p>
          </div>
          {latest.forecast_status !== "fresh" ? (
            <div className="mt-3 space-y-2 border-t border-slate-100 pt-2">
              <div className="text-[11px] font-semibold text-amber-800">
                Insufficient or stale evidence — request follow-up run
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={reinspReason}
                  onChange={(e) => setReinspReason(e.target.value)}
                  placeholder="Reason for reinspection..."
                  className="flex-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => reinspectionMutation.mutate()}
                  disabled={reinspectionMutation.isPending}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Request Reinspection</span>
                </button>
              </div>
              {reinspMsg ? <p className="text-[11px] text-emerald-700">{reinspMsg}</p> : null}
            </div>
          ) : null}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Priority &amp; Inspector Verification
          </div>
          <p className="mt-2 rounded-lg bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-700">
            {latest.priority_reason || "Not yet prioritized."}
          </p>
          <div className="mt-1.5 font-mono text-[11px] text-slate-500">
            Policy: {latest.priority_policy_version || "—"}
          </div>

          {canReview && latest.inspection_id ? (
            <form onSubmit={handleReviewSubmit} className="mt-3 space-y-2 border-t border-slate-100 pt-3">
              <div className="text-xs font-semibold text-slate-800">Confirm or Correct Severity Grade</div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Verified severity grade"
                  value={reviewGrade}
                  onChange={(e) => setReviewGrade(e.target.value as SeverityGrade)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="Normal">Normal</option>
                  <option value="Low">Low</option>
                  <option value="Moderate">Moderate</option>
                  <option value="High">High</option>
                </select>
                <button
                  type="submit"
                  disabled={reviewMutation.isPending}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{needsCorrectionReason ? "Submit Correction" : "Confirm Grade"}</span>
                </button>
              </div>
              {needsCorrectionReason ? (
                <input
                  type="text"
                  required
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  placeholder="Required: explain why you are overriding the model grade..."
                  className="w-full rounded-md border border-amber-300 bg-amber-50/40 px-2.5 py-1.5 text-xs"
                />
              ) : null}
              {reviewMsg ? <p className="text-xs font-medium text-emerald-700">{reviewMsg}</p> : null}
              {reviewErr ? <p className="text-xs font-medium text-red-700">{reviewErr}</p> : null}
            </form>
          ) : (
            <div className="mt-3 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
              Grade verification is restricted to authorized Inspectors and Administrators.
            </div>
          )}
        </div>
      </div>

      {/* Longitudinal Trajectory + Forecast Chart */}
      {trajectoryData.length > 1 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Historical Longitudinal-Level Trajectory &amp; 30-Day Projection
              </h2>
              <p className="text-xs text-slate-500">
                Dashed thresholds mark rule cutoffs (Low 6 mm · Moderate 10 mm · High 15 mm).
              </p>
            </div>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trajectoryData} margin={{ top: 10, right: 20, bottom: 5, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                <YAxis unit=" mm" tick={{ fontSize: 11 }} domain={[0, "auto"]} />
                <Tooltip formatter={(v: unknown, name: string) => [`${Number(v).toFixed(2)} mm`, name]} />
                <ReferenceLine y={15} stroke="#dc2626" strokeDasharray="4 4" label={{ value: "High (15mm)", fontSize: 10, fill: "#dc2626" }} />
                <ReferenceLine y={10} stroke="#f59e0b" strokeDasharray="4 4" label={{ value: "Mod (10mm)", fontSize: 10, fill: "#b45309" }} />
                <ReferenceLine y={6} stroke="#3b82f6" strokeDasharray="4 4" />
                <Line
                  type="monotone"
                  dataKey="observed"
                  name="Observed Longitudinal"
                  stroke="#0f172a"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="forecast"
                  name="30d Forecast"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  strokeDasharray="5 3"
                  dot={{ r: 4 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : null}

      {/* Latest Channels + Diverging Local SHAP Drivers */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-5">
          <h2 className="text-sm font-bold text-slate-900">Latest Geometry Channels</h2>
          {latestInsp ? (
            <dl className="mt-3 divide-y divide-slate-100 text-xs">
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Longitudinal level abs max</dt>
                <dd className="font-bold tabular-nums text-slate-900">
                  {formatMm(latestInsp.longitudinal_level_abs_max_mm)}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Alignment deviation</dt>
                <dd className="tabular-nums">{formatMm(latestInsp.alignment_deviation_mm)}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Gauge deviation</dt>
                <dd className="tabular-nums">{formatMm(latestInsp.gauge_deviation_mm)}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Cross level</dt>
                <dd className="tabular-nums">{formatMm(latestInsp.cross_level_mm)}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">
                  Track twist {latestInsp.twist_base_m ? `(base ${latestInsp.twist_base_m} m)` : ""}
                </dt>
                <dd className="tabular-nums">{formatMm(latestInsp.twist_mm)}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Source record</dt>
                <dd className="font-mono text-[11px] tabular-nums text-slate-700">
                  {latestInsp.source_system} / {latestInsp.source_record_id}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="mt-2 text-xs text-slate-500">No inspection readings available.</p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Local SHAP Drivers</h2>
            {shapData?.status === "available" ? (
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] text-slate-600">
                Explaining class <strong>{shapData.target_class}</strong> ({shapData.output_type} ·{" "}
                {shapData.estimator})
              </span>
            ) : null}
          </div>

          {shapData?.status === "available" && shapData.drivers?.length > 0 ? (
            <div className="mt-3 space-y-2.5">
              {shapData.drivers.map((d) => {
                const pos = d.contribution >= 0;
                const halfPct = Math.min(100, Math.round((Math.abs(d.contribution) / maxAbsShap) * 100));
                return (
                  <div key={d.feature} className="grid grid-cols-12 items-center gap-2 text-xs">
                    <div className="col-span-5 truncate font-medium text-slate-700" title={d.label}>
                      {d.label}
                    </div>
                    <div className="col-span-2 text-right font-mono text-[11px] tabular-nums text-slate-500">
                      {typeof d.value === "number" ? d.value.toFixed(2) : String(d.value)}
                    </div>
                    {/* Centered Diverging Attribution Track */}
                    <div className="col-span-3 flex items-center">
                      <div className="flex h-2.5 w-1/2 justify-end overflow-hidden rounded-l bg-slate-100">
                        {!pos ? (
                          <div className="h-full bg-blue-500" style={{ width: `${Math.max(8, halfPct)}%` }} />
                        ) : null}
                      </div>
                      <div className="h-4 w-px bg-slate-400" />
                      <div className="flex h-2.5 w-1/2 justify-start overflow-hidden rounded-r bg-slate-100">
                        {pos ? (
                          <div className="h-full bg-red-500" style={{ width: `${Math.max(8, halfPct)}%` }} />
                        ) : null}
                      </div>
                    </div>
                    <div
                      className={`col-span-2 text-right font-mono text-[11px] font-bold tabular-nums ${
                        pos ? "text-red-700" : "text-blue-700"
                      }`}
                    >
                      {pos ? "+" : ""}
                      {d.contribution.toFixed(3)}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <AlertCircle className="h-4 w-4 text-slate-500" />
              <span>{shapData?.reason || "SHAP explanation unavailable for this assessment."}</span>
            </div>
          )}
        </div>
      </div>

      {/* Maintenance History & Coverage */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900">Maintenance Events</h2>
          {maintenance_events.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">No recorded maintenance interventions on this segment.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-xs">
              {maintenance_events.map((ev) => (
                <li key={ev.id} className="py-2">
                  <div className="flex items-center justify-between font-medium text-slate-900">
                    <span>{ev.activity_type}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        ev.geometry_changed ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {ev.geometry_changed ? "Geometry Changed" : "Non-geometry"}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                    Completed: {formatUtcDate(ev.completed_at, true)}
                    {ev.work_order_id ? ` · Work Order #${ev.work_order_id}` : ""}
                  </div>
                  {ev.notes ? <p className="mt-1 text-[11px] text-slate-600">{ev.notes}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900">Maintenance History Coverage &amp; Open Work Orders</h2>
          <div className="mt-2 space-y-1.5 text-xs">
            {maintenance_coverages.map((c) => (
              <div key={c.id} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="font-medium tabular-nums text-slate-800">
                  Covered: {formatUtcDate(c.covered_from)} → {formatUtcDate(c.covered_to)}
                </div>
                <div className="text-[11px] text-slate-500">
                  Known from {formatUtcDate(c.known_from)} · {c.source_note || "CMMS"}
                </div>
              </div>
            ))}
          </div>
          {open_work_orders.length > 0 ? (
            <div className="mt-3 border-t border-slate-100 pt-2">
              <div className="text-[11px] font-semibold text-slate-500">Open Work Orders</div>
              <div className="mt-1 space-y-1">
                {open_work_orders.map((wo) => (
                  <Link
                    key={wo.id}
                    to={`/app/maintenance/work-orders/${wo.id}${buildQueryString()}`}
                    className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/50 px-2.5 py-1.5 text-xs text-blue-800 hover:bg-blue-50"
                  >
                    <span>
                      #{wo.id} {wo.title}
                    </span>
                    <span className="font-semibold">{wo.status}</span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Paginated Inspection History */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-bold text-slate-900">Inspection &amp; Review History (UTC)</h2>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              disabled={historyPage <= 1}
              onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
            >
              Prev
            </button>
            <span className="tabular-nums text-slate-600">
              Page {historyPage} of {Math.max(1, Math.ceil((historyQuery.data?.total || 0) / 10))}
            </span>
            <button
              type="button"
              disabled={historyPage * 10 >= (historyQuery.data?.total || 0)}
              onClick={() => setHistoryPage((p) => p + 1)}
              className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              <tr>
                <th className="px-4 py-2">Observed (UTC)</th>
                <th className="px-3 py-2">Source ID</th>
                <th className="px-3 py-2">Basis</th>
                <th className="px-3 py-2 text-right">Long.</th>
                <th className="px-3 py-2 text-right">Align.</th>
                <th className="px-3 py-2 text-right">Gauge</th>
                <th className="px-3 py-2">Predicted</th>
                <th className="px-3 py-2">Verified</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(historyQuery.data?.items || []).map((item) => (
                <tr key={item.inspection_id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 tabular-nums">{formatUtcDate(item.observed_at, true)}</td>
                  <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-slate-700">
                    {item.source_record_id}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{item.measurement_basis}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {formatMm(item.longitudinal_level_abs_max_mm)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMm(item.alignment_deviation_mm)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMm(item.gauge_deviation_mm)}</td>
                  <td className="px-3 py-2">
                    {item.predicted_grade ? <SeverityBadge grade={item.predicted_grade} /> : "—"}
                  </td>
                  <td className="px-3 py-2">
                    {item.verified_grade ? (
                      <div className="space-y-0.5">
                        <SeverityBadge grade={item.verified_grade} />
                        {item.reviews[0]?.correction_reason ? (
                          <div className="text-[10px] text-slate-500">{item.reviews[0].correction_reason}</div>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-slate-400">Pending</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
