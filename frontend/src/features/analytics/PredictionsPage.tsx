import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BrainCircuit, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { apiRequest, formatMm, formatUtcDate, type SegmentSummary, type ShapExplanation } from "../../lib/api";
import { railguardService } from "../../lib/railguardService";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ErrorState, LoadingState } from "../../components/DataState";
import { SeverityBadge } from "../../components/SeverityBadge";

export function PredictionsPage() {
  const { corridor, track, buildQueryString } = useWorkspaceFilters();
  const [selectedSegId, setSelectedSegId] = useState<number | null>(null);

  const qs = buildQueryString();
  const segmentsQuery = useQuery({
    queryKey: ["predictions-segments", corridor, track],
    queryFn: () => apiRequest<SegmentSummary[]>(`/segments${qs}`),
  });

  if (segmentsQuery.isLoading) return <LoadingState label="Loading AI predictions & SHAP drivers..." />;
  if (segmentsQuery.isError) {
    return <ErrorState message={(segmentsQuery.error as Error).message} onRetry={() => segmentsQuery.refetch()} />;
  }

  const segments = segmentsQuery.data || [];
  const active = segments.find((s) => s.id === selectedSegId) || segments[0] || null;

  if (!active) {
    return <ErrorState message="No assessed segments available for current filters." />;
  }

  const uncertainty = railguardService.deriveUncertainty(active);
  const baseline = railguardService.computeAdaptiveBaseline(active);
  const shapData = active.latest.shap_explanation as ShapExplanation;
  const maxAbsShap = Math.max(0.05, ...(shapData?.drivers || []).map((d) => Math.abs(d.contribution)));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100">
            AI Predictions &amp; Explainability Workbench
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Inspect model confidence separately from engineering certainty, adaptive baseline drift, sensor reliability, and local SHAP attributions.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-950/50 px-3 py-1 text-xs font-semibold text-[#14B8A6]">
          <BrainCircuit className="h-3.5 w-3.5" />
          <span>Model {active.latest.model_version_tag || "demo-v1.0.0"}</span>
        </span>
      </div>

      {/* Explicit Model Confidence vs Engineering Certainty Banner */}
      <div className="flex items-start gap-2.5 rounded-xl border border-sky-500/35 bg-sky-950/50 p-3.5 text-xs text-slate-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#14B8A6]" />
        <div>
          <strong>Model Confidence vs. Engineering Certainty:</strong> Model confidence reflects the classifier&apos;s
          statistical probability for the top severity grade. Engineering certainty additionally evaluates
          maintenance coverage gaps, post-repair forecast staleness, sensor quality flags, and whether a human
          inspector has verified the observation.
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Segment Selector List */}
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] shadow-sm lg:col-span-4">
          <div className="border-b border-slate-800 px-4 py-3">
            <h2 className="text-sm font-bold text-slate-100">Assessed Segments ({segments.length})</h2>
          </div>
          <ul className="max-h-[580px] divide-y divide-slate-800/80 overflow-y-auto">
            {segments.map((s) => {
              const unc = railguardService.deriveUncertainty(s);
              const isSel = s.id === active.id;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedSegId(s.id)}
                    className={`flex w-full items-center justify-between px-4 py-3 text-left text-xs transition ${
                      isSel ? "bg-sky-950/50" : "hover:bg-slate-900/70"
                    }`}
                  >
                    <div>
                      <div className="font-mono font-bold text-slate-100">{s.segment_code}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                        Conf: {(unc.modelConfidence * 100).toFixed(0)}% · {unc.engineeringCertainty}
                      </div>
                    </div>
                    <SeverityBadge grade={s.latest.predicted_grade || s.latest.effective_grade} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Selected Prediction Card & Explanation */}
        <div className="space-y-4 lg:col-span-8">
          <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
              <div>
                <Link
                  to={`/app/segments/${active.id}${qs}`}
                  className="font-mono text-lg font-bold text-[#14B8A6] hover:underline"
                >
                  {active.segment_code}
                </Link>
                <div className="text-xs text-slate-400 tabular-nums">
                  Observed {formatUtcDate(active.latest.observed_at, true)} · {active.latest.measurement_basis}
                </div>
              </div>
              <SeverityBadge grade={active.latest.predicted_grade} suffix="(Model)" />
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3">
                <div className="text-[11px] text-slate-400">Model Confidence (Statistical)</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-slate-100">
                  {(uncertainty.modelConfidence * 100).toFixed(1)}%
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">Max class probability</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3">
                <div className="text-[11px] text-slate-400">Engineering Certainty</div>
                <div className="mt-1 text-sm font-bold text-slate-100">{uncertainty.engineeringCertainty}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">Sensor: {uncertainty.sensorReliability}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3">
                <div className="text-[11px] text-slate-400">Adaptive Baseline Analysis</div>
                <div className="mt-1 text-sm font-bold text-slate-100">{baseline.statusLabel}</div>
                <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                  {formatMm(active.latest.observed_longitudinal_mm)} vs {baseline.baselineMm.toFixed(1)} mm
                </div>
              </div>
            </div>

            {/* Class Probabilities */}
            <div className="mt-4 space-y-1.5">
              <div className="text-xs font-semibold text-slate-300">Class Probability Estimates</div>
              <div className="grid gap-2 sm:grid-cols-4">
                {["High", "Moderate", "Low", "Normal"].map((cls) => {
                  const p = active.latest.class_probabilities?.[cls] ?? 0;
                  return (
                    <div key={cls} className="rounded-lg border border-slate-800 p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-300">{cls}</span>
                        <span className="font-mono font-bold tabular-nums">{(p * 100).toFixed(1)}%</span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800/80">
                        <div className="h-full bg-[#0D9488]" style={{ width: `${Math.round(p * 100)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Uncertainty Warnings */}
            <div className="mt-4">
              {uncertainty.uncertaintyWarnings.length > 0 ? (
                <div className="space-y-1 rounded-lg border border-amber-500/35 bg-amber-950/45 p-3 text-xs text-amber-300">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ShieldAlert className="h-4 w-4" />
                    <span>Uncertainty &amp; Reliability Warnings</span>
                  </div>
                  {uncertainty.uncertaintyWarnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-950/45 p-3 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>No engineering uncertainty warnings: complete history, nominal sensor flags, and fresh forecast.</span>
                </div>
              )}
            </div>
          </div>

          {/* SHAP Visualization & Explanation */}
          <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-100">SHAP Feature-Importance Attribution</h2>
              {shapData?.status === "available" ? (
                <span className="rounded-full border border-slate-800 bg-[#070B14] px-2.5 py-0.5 text-[11px] text-slate-400">
                  Target: <strong>{shapData.target_class}</strong> ({shapData.output_type})
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {active.latest.priority_reason}
            </p>
            {shapData?.status === "available" && shapData.drivers?.length > 0 ? (
              <div className="mt-3 space-y-2.5">
                {shapData.drivers.map((d) => {
                  const pos = d.contribution >= 0;
                  const halfPct = Math.min(100, Math.round((Math.abs(d.contribution) / maxAbsShap) * 100));
                  return (
                    <div key={d.feature} className="grid grid-cols-12 items-center gap-2 text-xs">
                      <div className="col-span-5 truncate font-medium text-slate-300">{d.label}</div>
                      <div className="col-span-2 text-right font-mono text-[11px] tabular-nums text-slate-400">
                        {typeof d.value === "number" ? d.value.toFixed(2) : String(d.value)}
                      </div>
                      <div className="col-span-3 flex items-center">
                        <div className="flex h-2.5 w-1/2 justify-end overflow-hidden rounded-l bg-slate-800/80">
                          {!pos ? <div className="h-full bg-[#0D9488]" style={{ width: `${Math.max(8, halfPct)}%` }} /> : null}
                        </div>
                        <div className="h-4 w-px bg-slate-400" />
                        <div className="flex h-2.5 w-1/2 justify-start overflow-hidden rounded-r bg-slate-800/80">
                          {pos ? <div className="h-full bg-red-600" style={{ width: `${Math.max(8, halfPct)}%` }} /> : null}
                        </div>
                      </div>
                      <div className={`col-span-2 text-right font-mono text-[11px] font-bold tabular-nums ${pos ? "text-red-400" : "text-[#14B8A6]"}`}>
                        {pos ? "+" : ""}
                        {d.contribution.toFixed(3)}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-400">
                <AlertTriangle className="h-4 w-4" />
                <span>{shapData?.reason || "SHAP attributions unavailable."}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
