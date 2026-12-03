import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Gauge,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import {
  apiRequest,
  ApiError,
  formatChainage,
  formatMm,
  formatUtcDate,
  type SegmentSummary,
  type WorkOrder,
} from "../lib/api";
import { railguardService, type RecentVisionSummary } from "../lib/railguardService";
import { computeCompositeRiskIndex, computeTsrAdvisory } from "../lib/trackEngineering";
import { useAuth } from "../app/AuthContext";
import { useWorkspaceFilters } from "../app/FilterContext";
import { SeverityBadge } from "./SeverityBadge";
import { ForecastStatusBadge, VerificationBadge } from "./StatusBadge";

interface DrawerSegmentDetail {
  open_work_orders: Array<{
    id: number;
    title: string;
    status: string;
    priority_grade_snapshot: string;
    created_at: string;
  }>;
  maintenance_events: Array<{
    id: number;
    activity_type: string;
    geometry_changed: boolean;
    completed_at: string;
  }>;
}

export function SegmentInspectorDrawer({
  segment,
  visionInfo,
  onClose,
}: {
  segment: SegmentSummary | null;
  visionInfo?: RecentVisionSummary;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const { buildQueryString } = useWorkspaceFilters();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ["drawer-segment-detail", segment?.id],
    queryFn: () => apiRequest<DrawerSegmentDetail>(`/segments/${segment!.id}`),
    enabled: Boolean(segment?.id),
  });

  const confirmMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/inspections/${segment!.latest.inspection_id}/reviews`, {
        method: "POST",
        body: JSON.stringify({
          grade: segment!.latest.predicted_grade || segment!.latest.effective_grade || "Normal",
          correction_reason: null,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Confirmed predicted severity grade.");
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["overview-segments"] });
      queryClient.invalidateQueries({ queryKey: ["maintenance-queue"] });
      queryClient.invalidateQueries({ queryKey: ["segment", segment?.id] });
    },
    onError: (err) => {
      setFeedback(null);
      setErrorMsg(err instanceof ApiError ? err.message : "Failed to verify grade");
    },
  });

  const createWoMutation = useMutation({
    mutationFn: () =>
      apiRequest<WorkOrder>("/work-orders", {
        method: "POST",
        body: JSON.stringify({
          segment_id: segment!.id,
          title: `Corrective Geometry Maintenance — ${segment!.segment_code}`,
          description: `Dispatched from Overview Segment Drawer (${segment!.latest.effective_grade} severity, ${formatMm(segment!.latest.observed_longitudinal_mm)}).`,
        }),
      }),
    onSuccess: (wo) => {
      setErrorMsg(null);
      setFeedback(`Work order #${wo.id} created.`);
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["overview-wos"] });
      queryClient.invalidateQueries({ queryKey: ["drawer-segment-detail", segment?.id] });
    },
    onError: (err) => {
      setFeedback(null);
      setErrorMsg(err instanceof ApiError ? err.message : "Could not create work order");
    },
  });

  if (!segment) return null;

  const qs = buildQueryString();
  const uncertainty = railguardService.deriveUncertainty(segment);
  const baseline = railguardService.computeAdaptiveBaseline(segment);
  const tsr = computeTsrAdvisory(segment);
  const ctri = computeCompositeRiskIndex(segment, visionInfo);
  const canReview = user?.role === "inspector" || user?.role === "admin";
  const canPlan = user?.role === "planner" || user?.role === "admin";
  const openWos = detailQuery.data?.open_work_orders || [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0C0A09]/35 backdrop-blur-sm" onClick={onClose}>
      <aside
        aria-label="Segment quick telemetry drawer"
        className="liquid-glass animate-fade-up flex h-full w-full max-w-md flex-col overflow-hidden border-l border-stone-800 bg-stone-900/80 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-stone-800 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-base font-bold text-[#F8FAFC]">{segment.segment_code}</span>
              <SeverityBadge grade={segment.latest.effective_grade} />
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              {segment.corridor_code} · Track {segment.track_code} · {formatChainage(segment.start_chainage_m, segment.end_chainage_m)} · {segment.track_type}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close segment drawer"
            className="rounded-lg border border-stone-800 bg-stone-900/80 p-1.5 text-slate-400 hover:bg-stone-800/80 hover:text-[#F8FAFC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {feedback ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-950/45 px-3 py-2 text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          ) : null}
          {errorMsg ? (
            <div className="rounded-xl border border-red-500/35 bg-red-950/50 px-3 py-2 text-red-300">{errorMsg}</div>
          ) : null}

          {/* Geometry & 30d Forecast Metrics */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3">
              <div className="text-[11px] text-slate-400">Latest Longitudinal</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[#F8FAFC]">
                {formatMm(segment.latest.observed_longitudinal_mm)}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-400">
                {formatUtcDate(segment.latest.observed_at)}
              </div>
            </div>
            <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3">
              <div className="text-[11px] text-slate-400">30-Day Horizon Δ</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[#F8FAFC]">
                {formatMm(segment.latest.forecasted_change_mm, true)}
              </div>
              <div className="mt-1">
                <ForecastStatusBadge status={segment.latest.forecast_status} />
              </div>
            </div>
          </div>

          {/* TSR Speed Advisory & Composite Track Risk */}
          <div className="rounded-xl border border-stone-800 bg-[#14110F] p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Gauge className="h-3.5 w-3.5 text-[#F97316]" />
                Speed Advisory &amp; Composite Risk
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                  tsr.tone === "critical"
                    ? "bg-red-950/60 text-red-300"
                    : tsr.tone === "warning"
                      ? "bg-amber-950/60 text-[#FACC15]"
                      : "bg-emerald-950/60 text-emerald-300"
                }`}
              >
                {tsr.label}
              </span>
            </div>
            <div className="text-[11px] text-slate-400">{tsr.reason}</div>
            <div className="pt-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-300">CTRI ({ctri.tier})</span>
                <span className="font-mono font-bold text-[#F97316]">{ctri.score}/100</span>
              </div>
              <div className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-stone-800">
                <div className="bg-[#F97316]" style={{ width: `${ctri.geometryPts}%` }} />
                <div className="bg-[#FACC15]" style={{ width: `${ctri.visionPts}%` }} />
              </div>
              <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400">
                <span>Geometry: {ctri.geometryPts} pts</span>
                <span>Vision AI: {ctri.visionPts} pts</span>
              </div>
            </div>
          </div>

          {/* Adaptive Baseline & Verification */}
          <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Activity className="h-3.5 w-3.5 text-[#FACC15]" />
                Adaptive Baseline &amp; Certainty
              </span>
              <VerificationBadge status={segment.latest.verification_status} />
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>{segment.track_type} Baseline ({baseline.baselineMm.toFixed(1)} mm)</span>
              <span className="font-semibold tabular-nums text-[#F8FAFC]">
                +{baseline.deviationFromBaselineMm.toFixed(1)} mm ({baseline.statusLabel})
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>Model Confidence / Engineering Certainty</span>
              <span className="font-semibold text-[#F8FAFC]">
                {(uncertainty.modelConfidence * 100).toFixed(0)}% · {uncertainty.engineeringCertainty}
              </span>
            </div>
            {uncertainty.uncertaintyWarnings.length > 0 ? (
              <div className="flex items-start gap-1.5 rounded-lg bg-amber-950/45 px-2.5 py-2 text-[11px] text-amber-300">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>{uncertainty.uncertaintyWarnings[0]}</span>
              </div>
            ) : null}
          </div>

          {/* SHAP Top Drivers */}
          {"drivers" in segment.latest.shap_explanation &&
          segment.latest.shap_explanation.drivers?.length ? (
            <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Sparkles className="h-3.5 w-3.5 text-[#FACC15]" />
                <span>Top SHAP Severity Drivers</span>
              </div>
              <div className="space-y-1.5">
                {segment.latest.shap_explanation.drivers.slice(0, 4).map((d) => (
                  <div key={d.feature} className="flex items-center justify-between rounded-lg bg-stone-900/70 px-2.5 py-1.5">
                    <span className="truncate max-w-[230px] text-[11px] font-medium text-slate-300" title={d.feature}>
                      {d.label || d.feature}
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums ${
                        d.contribution >= 0 ? "text-red-400" : "text-emerald-400"
                      }`}
                    >
                      {d.contribution >= 0 ? "+" : ""}
                      {d.contribution.toFixed(3)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Linked Vision AI Defect Summary */}
          <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Camera className="h-3.5 w-3.5 text-[#FACC15]" />
                <span>Vision AI Surface Inspection</span>
              </span>
              {visionInfo ? <SeverityBadge grade={visionInfo.overall_condition} /> : null}
            </div>
            {visionInfo ? (
              <div className="space-y-1 text-slate-400">
                <div className="flex justify-between">
                  <span>Latest Scan Detections</span>
                  <strong className="text-[#F8FAFC]">{visionInfo.detections_count} defect box(es)</strong>
                </div>
                <div className="flex justify-between">
                  <span>Source Image</span>
                  <span className="truncate max-w-[190px] font-mono text-[11px]">{visionInfo.source || "—"}</span>
                </div>
                <Link
                  to={`/app/inspections?tab=image&segment=${encodeURIComponent(segment.segment_code)}`}
                  className="inline-flex items-center gap-1 pt-1 font-semibold text-[#FACC15] hover:underline"
                >
                  Inspect Vision Overlay →
                </Link>
              </div>
            ) : (
              <div className="flex items-center justify-between text-slate-400">
                <span>No linked vision scan logged yet.</span>
                <Link
                  to={`/app/inspections?tab=image&segment=${encodeURIComponent(segment.segment_code)}`}
                  className="font-semibold text-[#FACC15] hover:underline"
                >
                  Run Scan →
                </Link>
              </div>
            )}
          </div>

          {/* Open Work Orders */}
          <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Wrench className="h-3.5 w-3.5 text-slate-400" />
                <span>Open Work Orders ({openWos.length})</span>
              </span>
            </div>
            {openWos.length === 0 ? (
              <p className="text-slate-400">No active maintenance work orders on this segment.</p>
            ) : (
              <div className="space-y-1.5">
                {openWos.map((w) => (
                  <Link
                    key={w.id}
                    to={`/app/maintenance/work-orders/${w.id}${qs}`}
                    className="flex items-center justify-between rounded-lg border border-stone-800 bg-[#181412] px-2.5 py-2 hover:border-[#F97316]"
                  >
                    <span className="truncate font-medium text-slate-200">{w.title}</span>
                    <span className="ml-2 shrink-0 rounded bg-stone-800/80 px-1.5 py-0.5 text-[10px] font-semibold">
                      {w.status}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer Quick Actions */}
        <div className="border-t border-stone-800 bg-stone-900/80 px-5 py-3.5 space-y-2">
          <div className="flex flex-wrap gap-2">
            {canReview && segment.latest.inspection_id && segment.latest.verification_status !== "verified" ? (
              <button
                type="button"
                disabled={confirmMutation.isPending}
                onClick={() => confirmMutation.mutate()}
                className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {confirmMutation.isPending ? "Confirming..." : "Confirm Predicted Grade"}
              </button>
            ) : null}
            {canPlan && openWos.length === 0 ? (
              <button
                type="button"
                disabled={createWoMutation.isPending}
                onClick={() => createWoMutation.mutate()}
                className="flex-1 rounded-lg bg-stone-800 border border-stone-700 px-3 py-2 text-xs font-semibold text-white hover:bg-stone-700 disabled:opacity-50"
              >
                {createWoMutation.isPending ? "Creating..." : "Create Work Order"}
              </button>
            ) : null}
            {segment.latest.effective_grade === "High" && !canReview && !canPlan ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" /> Read-only view for current role
              </span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              navigate(`/app/segments/${segment.id}${qs}`);
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
          >
            <span>Open Full Segment Telemetry</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </aside>
    </div>
  );
}
