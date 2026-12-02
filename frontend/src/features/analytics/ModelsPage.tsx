import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer, TrendingUp } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiRequest, formatUtcDate, type SegmentSummary } from "../../lib/api";
import { railguardService, type VisionDatasetMetricsResponse } from "../../lib/railguardService";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ErrorState, LoadingState } from "../../components/DataState";

interface ActiveModelMetricsResponse {
  version_tag: string;
  status: string;
  classifier_name: string;
  regressor_name: string;
  timeseries_name: string;
  schema_version: string;
  training_period_start: string;
  training_period_end: string;
  test_period_start: string;
  test_period_end: string;
  provenance: {
    data_source: string;
    label_source: string;
    rule_agreement_on_test: number;
    snapshot_row_count: number;
    train_rows: number;
    test_rows: number;
  };
  metrics: {
    classification: {
      selected_model: string;
      rule_agreement_on_test: number;
      test_support_total: number;
      models: Record<
        string,
        {
          accuracy: number;
          macro_f1: number;
          high_recall: number;
          high_underpredicted_count: number;
          ovr_roc_auc: number | null;
          roc_auc_note: string;
          val_macro_f1: number;
        }
      >;
      selected_metrics: {
        macro_f1: number;
        high_recall: number;
        confusion_matrix: { labels: string[]; matrix: number[][] };
      };
      permutation_importance: Array<{
        feature: string;
        label: string;
        importance_mean: number;
        importance_std: number;
      }>;
      learning_curve?: Array<{
        train_fraction: number;
        train_rows: number;
        train_macro_f1: number;
        test_macro_f1: number;
      }>;
      validation_curve?: Array<{
        param_name: string;
        param_value: number;
        train_macro_f1: number;
        val_macro_f1: number;
      }>;
    };
    regression: {
      eligible_pair_count: number;
      train_pair_count: number;
      test_pair_count: number;
      selected_model: string;
      models?: Record<
        string,
        {
          mae_mm: number | null;
          rmse_mm: number | null;
          worsening_mae_mm: number | null;
          val_mae_mm?: number;
        }
      >;
    };
    queue_replay?: {
      capacity_k: number;
      waves_evaluated?: number;
      outcome_definition?: string;
      policy_capture_rate?: number;
      severity_only_capture_rate?: number;
      policy_priority_captured?: number;
      severity_only_priority_captured?: number;
      total_verified_priority_cases?: number;
    };
  };
}

export function ModelsPage() {
  const { buildQueryString } = useWorkspaceFilters();
  const qs = buildQueryString();

  const metricsQuery = useQuery({
    queryKey: ["active-model-metrics"],
    queryFn: () => apiRequest<ActiveModelMetricsResponse>("/models/active/metrics"),
  });

  const segmentsQuery = useQuery({
    queryKey: ["analytics-segments"],
    queryFn: () => apiRequest<SegmentSummary[]>(`/segments${qs}`),
  });

  const visionQuery = useQuery({
    queryKey: ["vision-dataset-metrics"],
    queryFn: () => railguardService.getVisionDatasetMetrics(),
  });

  if (metricsQuery.isLoading) return <LoadingState label="Loading analytics & model evaluation..." />;
  if (metricsQuery.isError) {
    return <ErrorState message={(metricsQuery.error as Error).message} onRetry={() => metricsQuery.refetch()} />;
  }

  const m = metricsQuery.data!;
  const cls = m.metrics.classification;
  const reg = m.metrics.regression;
  const cm = cls.selected_metrics.confusion_matrix;
  const qr = m.metrics.queue_replay;
  const segments = segmentsQuery.data || [];

  // Zone-wise comparison by track_code
  const zoneComparison = Object.entries(
    segments.reduce<Record<string, { sum: number; count: number; high: number }>>((acc, s) => {
      const key = `Track ${s.track_code}`;
      if (!acc[key]) acc[key] = { sum: 0, count: 0, high: 0 };
      acc[key].sum += s.latest.observed_longitudinal_mm ?? 0;
      acc[key].count += 1;
      if (s.latest.effective_grade === "High") acc[key].high += 1;
      return acc;
    }, {})
  ).map(([zone, st]) => ({
    zone,
    avg_longitudinal_mm: Number((st.sum / Math.max(1, st.count)).toFixed(2)),
    critical_segments: st.high,
  }));

  const handleCsvExport = () => {
    railguardService.exportRowsToCsv(
      `railguard_analytics_${m.version_tag}.csv`,
      ["Model", "Val Macro F1", "Test Accuracy", "Test Macro F1", "Critical (High) Recall", "High Underpredicted"],
      Object.entries(cls.models).map(([name, st]) => [
        name,
        st.val_macro_f1,
        st.accuracy,
        st.macro_f1,
        st.high_recall,
        st.high_underpredicted_count,
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100">
            Model Performance &amp; Analytics Reports
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Active bundle <strong className="font-mono">{m.version_tag}</strong> · Source:{" "}
            <strong>{m.provenance.data_source}</strong> ({m.provenance.label_source})
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <Link
            to={`/app/analytics/trends${qs}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0D1424] px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-900/70"
          >
            <TrendingUp className="h-3.5 w-3.5 text-[#14B8A6]" />
            <span>Corridor Trends</span>
          </Link>
          <button
            type="button"
            onClick={handleCsvExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0D1424] px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-900/70"
          >
            <Download className="h-3.5 w-3.5 text-[#14B8A6]" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F766E]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Key Metrics Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-3.5 text-xs shadow-sm">
          <div className="text-slate-400">Critical-Class (High) Recall</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-red-400">
            {(cls.selected_metrics.high_recall * 100).toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">{cls.selected_model}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-3.5 text-xs shadow-sm">
          <div className="text-slate-400">Test Macro-F1</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#14B8A6]">
            {cls.selected_metrics.macro_f1.toFixed(4)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Rule agreement {(cls.rule_agreement_on_test * 100).toFixed(1)}%
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-3.5 text-xs shadow-sm">
          <div className="text-slate-400">Inspection Snapshot Statistics</div>
          <div className="mt-1 text-lg font-bold tabular-nums text-slate-100">
            {m.provenance.snapshot_row_count} records
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Train {m.provenance.train_rows} / Test {m.provenance.test_rows}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-3.5 text-xs shadow-sm">
          <div className="text-slate-400">Eligible 30d Regression Pairs</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-slate-100">
            {reg.eligible_pair_count}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {formatUtcDate(m.test_period_start)} → {formatUtcDate(m.test_period_end)}
          </div>
        </div>
      </div>

      {/* Classification Comparison Table */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0D1424] shadow-sm">
        <div className="border-b border-slate-800 px-4 py-3">
          <h2 className="text-sm font-bold text-slate-100">
            Syllabus Units II &amp; III — Severity Classification Comparison (Test Support: {cls.test_support_total})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#070B14] text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Candidate Model</th>
                <th className="px-3 py-2.5 text-right">Val Macro F1</th>
                <th className="px-3 py-2.5 text-right">Test Accuracy</th>
                <th className="px-3 py-2.5 text-right">Test Macro F1</th>
                <th className="px-3 py-2.5 text-right">High Recall</th>
                <th className="px-3 py-2.5 text-right">High Underpredicted</th>
                <th className="px-3 py-2.5 text-right">OvR ROC-AUC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 tabular-nums">
              {Object.entries(cls.models).map(([name, stats]) => {
                const isSelected = name === cls.selected_model;
                return (
                  <tr key={name} className={isSelected ? "bg-sky-950/50 font-semibold" : ""}>
                    <td className="px-4 py-2.5">
                      {name}{" "}
                      {isSelected ? (
                        <span className="ml-1 rounded-full bg-[#0D9488] px-2 py-0.5 text-[10px] text-white">
                          Selected
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-right">{stats.val_macro_f1.toFixed(4)}</td>
                    <td className="px-3 py-2.5 text-right">{stats.accuracy.toFixed(4)}</td>
                    <td className="px-3 py-2.5 text-right">{stats.macro_f1.toFixed(4)}</td>
                    <td className="px-3 py-2.5 text-right">{stats.high_recall.toFixed(4)}</td>
                    <td className="px-3 py-2.5 text-right">{stats.high_underpredicted_count}</td>
                    <td className="px-3 py-2.5 text-right">
                      {stats.ovr_roc_auc !== null ? stats.ovr_roc_auc.toFixed(4) : "N/A"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confusion Matrix + Permutation Importance */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm lg:col-span-5">
          <h2 className="text-sm font-bold text-slate-100">Test Confusion Matrix ({cls.selected_model})</h2>
          <p className="mt-0.5 text-[11px] text-slate-400">Rows = Verified True Grade · Columns = Predicted Grade</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-separate border-spacing-1 text-center text-xs tabular-nums">
              <thead>
                <tr>
                  <th className="p-2 text-left text-[11px] text-slate-400">True \ Pred</th>
                  {cm.labels.map((lbl) => (
                    <th key={lbl} className="p-2 font-semibold text-slate-300">
                      {lbl}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cm.matrix.map((row, rIdx) => (
                  <tr key={cm.labels[rIdx]}>
                    <td className="p-2 text-left font-semibold text-slate-300">{cm.labels[rIdx]}</td>
                    {row.map((cell, cIdx) => {
                      const bgCls =
                        rIdx === cIdx
                          ? "bg-[#0D9488] text-white font-bold"
                          : cell > 0
                          ? "bg-amber-950/60 text-amber-300 font-semibold"
                          : "bg-slate-900/70 text-slate-400";
                      return (
                        <td key={cIdx} className={`rounded-md p-2.5 ${bgCls}`}>
                          {cell}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm lg:col-span-7">
          <h2 className="text-sm font-bold text-slate-100">
            Held-Out Permutation Feature Importance (Input Feature Level)
          </h2>
          <div className="mt-2 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={cls.permutation_importance.slice(0, 8)}
                layout="vertical"
                margin={{ top: 5, right: 20, left: 40, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="label" width={180} tick={{ fontSize: 10 }} />
                <Tooltip formatter={(val: unknown) => [Number(val).toFixed(4), "Macro F1 Drop"]} />
                <Bar dataKey="importance_mean" fill="#0D9488" radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Zone-wise Comparison + Regression */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm">
          <h2 className="text-sm font-bold text-slate-100">Zone-Wise Track Comparison</h2>
          <p className="mt-0.5 text-xs text-slate-400">Mean longitudinal level (mm) &amp; critical count by track zone</p>
          <div className="mt-3 h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={zoneComparison}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="zone" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="avg_longitudinal_mm" name="Avg Longitudinal (mm)" fill="#0D9488" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="critical_segments" name="Critical Segments" fill="#dc2626" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 text-xs shadow-sm">
          <h2 className="text-sm font-bold text-slate-100">
            Syllabus Unit IV — 30-Day Longitudinal Regression Comparison
          </h2>
          {reg.models ? (
            <table className="mt-3 w-full text-left">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2">Model</th>
                  <th className="py-2 text-right">Val MAE (mm)</th>
                  <th className="py-2 text-right">Test MAE (mm)</th>
                  <th className="py-2 text-right">Test RMSE (mm)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 tabular-nums">
                {Object.entries(reg.models).map(([name, st]) => (
                  <tr key={name} className={name === reg.selected_model ? "bg-sky-950/50 font-semibold" : ""}>
                    <td className="py-2">{name}</td>
                    <td className="py-2 text-right">{st.val_mae_mm?.toFixed(3) ?? "—"}</td>
                    <td className="py-2 text-right">{st.mae_mm?.toFixed(3) ?? "—"}</td>
                    <td className="py-2 text-right">{st.rmse_mm?.toFixed(3) ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          {qr && qr.policy_capture_rate !== undefined ? (
            <div className="mt-4 rounded-lg border border-slate-800 bg-[#070B14] p-3">
              <div className="font-semibold text-slate-200">Priority Queue Replay (K={qr.capacity_k})</div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                <span>Policy capture: {(qr.policy_capture_rate * 100).toFixed(1)}%</span>
                <span>Severity-only: {((qr.severity_only_capture_rate || 0) * 100).toFixed(1)}%</span>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Unit VI Curves */}
      {cls.learning_curve && cls.validation_curve ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-100">Syllabus Unit VI — Learning Curve</h2>
            <div className="mt-2 h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={cls.learning_curve}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="train_rows" tick={{ fontSize: 10 }} />
                  <YAxis domain={[0.4, 1.02]} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="train_macro_f1" name="Train Macro F1" stroke="#38BDF8" strokeWidth={2} isAnimationActive={false} />
                  <Line type="monotone" dataKey="test_macro_f1" name="Test Macro F1" stroke="#0D9488" strokeWidth={2} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-100">Syllabus Unit VI — Validation Curve (max_depth)</h2>
            <div className="mt-2 h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={cls.validation_curve}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="param_value" tick={{ fontSize: 10 }} />
                  <YAxis domain={[0.4, 1.02]} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="train_macro_f1" name="Train Macro F1" stroke="#38BDF8" strokeWidth={2} isAnimationActive={false} />
                  <Line type="monotone" dataKey="val_macro_f1" name="CV Val Macro F1" stroke="#d97706" strokeWidth={2} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : null}

      {/* EDA Diagnostics */}
      <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm">
        <h2 className="text-sm font-bold text-slate-100">Syllabus Unit I — EDA Diagnostic Gallery</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {[
            { file: "eda_class_distribution.png", title: "Class Distribution" },
            { file: "eda_missingness.png", title: "Feature Missingness" },
            { file: "eda_repeat_intervals.png", title: "Repeat-Visit Intervals" },
            { file: "eda_feature_correlations.png", title: "Feature Correlations" },
          ].map((plot) => (
            <div key={plot.file} className="overflow-hidden rounded-lg border border-slate-800 bg-[#070B14] p-2">
              <div className="mb-1 text-xs font-semibold text-slate-300">{plot.title}</div>
              <img
                src={`/api/v1/models/active/eda/${plot.file}`}
                alt={plot.title}
                className="w-full rounded bg-[#0D1424] object-contain"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Provided Multi-Class Railway Defect Vision Dataset Analysis */}
      {visionQuery.data?.dataset_report?.available ? (
        <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0D1424] p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-100">
                Provided Multi-Class Railway Track Defect Vision Dataset &amp; Evaluation
              </h2>
              <p className="text-xs text-slate-400">
                {visionQuery.data.dataset_report.dataset_path} · {visionQuery.data.dataset_report.image_resolution} imagery
              </p>
            </div>
            {visionQuery.data.version_tag ? (
              <span className="rounded-full border border-emerald-500/35 bg-emerald-950/45 px-3 py-1 text-xs font-semibold text-emerald-300">
                {visionQuery.data.selected_model} ({visionQuery.data.version_tag})
              </span>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-4 text-xs">
            <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3">
              <div className="text-slate-400">Total Images / Boxes</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-slate-100">
                {visionQuery.data.dataset_report.total_images} / {visionQuery.data.dataset_report.total_boxes}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3">
              <div className="text-slate-400">Held-Out Test Accuracy</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[#14B8A6]">
                {visionQuery.data.test_accuracy !== undefined
                  ? `${(visionQuery.data.test_accuracy * 100).toFixed(1)}%`
                  : "—"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3">
              <div className="text-slate-400">Test Macro-F1</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-slate-100">
                {visionQuery.data.test_macro_f1?.toFixed(4) ?? "—"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3">
              <div className="text-slate-400">Critical-Severity Recall</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-red-400">
                {visionQuery.data.critical_severity_recall !== undefined
                  ? `${(visionQuery.data.critical_severity_recall * 100).toFixed(1)}%`
                  : "—"}
              </div>
            </div>
          </div>

          {visionQuery.data.dataset_report.class_distribution ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={visionQuery.data.dataset_report.class_distribution}
                  layout="vertical"
                  margin={{ top: 5, right: 20, left: 40, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis type="number" tick={{ fontSize: 10 }} />
                  <YAxis type="category" dataKey="name" width={200} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="total_boxes" name="Total Bounding Boxes" fill="#0D9488" radius={[0, 4, 4, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : null}

          {visionQuery.data.dataset_report.data_quality_notes ? (
            <div className="rounded-lg border border-amber-500/35 bg-amber-950/45 p-3 text-xs text-amber-300">
              <div className="font-semibold">Dataset Audit Findings</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {visionQuery.data.dataset_report.data_quality_notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
