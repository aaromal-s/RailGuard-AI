import { useQuery } from "@tanstack/react-query";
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
import { apiRequest, formatUtcDate } from "../../lib/api";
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
  const metricsQuery = useQuery({
    queryKey: ["active-model-metrics"],
    queryFn: () => apiRequest<ActiveModelMetricsResponse>("/models/active/metrics"),
  });

  if (metricsQuery.isLoading) return <LoadingState label="Loading active model evaluation metrics..." />;
  if (metricsQuery.isError) {
    return <ErrorState message={(metricsQuery.error as Error).message} onRetry={() => metricsQuery.refetch()} />;
  }

  const m = metricsQuery.data!;
  const cls = m.metrics.classification;
  const reg = m.metrics.regression;
  const cm = cls.selected_metrics.confusion_matrix;
  const qr = m.metrics.queue_replay;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Model Performance &amp; Validation Evidence
          </h1>
          <p className="mt-0.5 text-xs text-slate-600">
            Active bundle <strong className="font-mono">{m.version_tag}</strong> · Source:{" "}
            <strong>{m.provenance.data_source}</strong> ({m.provenance.label_source})
          </p>
        </div>
        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
          {m.classifier_name} + {m.regressor_name}
        </span>
      </div>

      {/* Provenance & Temporal Splits */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm">
          <div className="text-slate-500">Training Period</div>
          <div className="mt-1 font-semibold tabular-nums text-slate-900">
            {formatUtcDate(m.training_period_start)} → {formatUtcDate(m.training_period_end)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">{m.provenance.train_rows} inspections</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm">
          <div className="text-slate-500">Final Held-Out Test Period</div>
          <div className="mt-1 font-semibold tabular-nums text-slate-900">
            {formatUtcDate(m.test_period_start)} → {formatUtcDate(m.test_period_end)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">{m.provenance.test_rows} inspections</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm">
          <div className="text-slate-500">Rule Baseline Agreement (Test)</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">
            {(cls.rule_agreement_on_test * 100).toFixed(1)}%
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm">
          <div className="text-slate-500">Eligible 30d Regression Pairs</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">
            {reg.eligible_pair_count}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            Train {reg.train_pair_count} / Test {reg.test_pair_count}
          </div>
        </div>
      </div>

      {/* Classification Comparison Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-bold text-slate-900">
            Syllabus Units II &amp; III — Severity Classification Comparison (Test Support: {cls.test_support_total})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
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
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {Object.entries(cls.models).map(([name, stats]) => {
                const isSelected = name === cls.selected_model;
                return (
                  <tr key={name} className={isSelected ? "bg-blue-50/70 font-semibold" : ""}>
                    <td className="px-4 py-2.5">
                      {name}{" "}
                      {isSelected ? (
                        <span className="ml-1 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] text-white">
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

      {/* Confusion Matrix Heatmap + Permutation Feature Importance */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-5">
          <h2 className="text-sm font-bold text-slate-900">Test Confusion Matrix ({cls.selected_model})</h2>
          <p className="mt-0.5 text-[11px] text-slate-500">Rows = Verified True Grade · Columns = Predicted Grade</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-separate border-spacing-1 text-center text-xs tabular-nums">
              <thead>
                <tr>
                  <th className="p-2 text-left text-[11px] text-slate-500">True \ Pred</th>
                  {cm.labels.map((lbl) => (
                    <th key={lbl} className="p-2 font-semibold text-slate-700">
                      {lbl}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cm.matrix.map((row, rIdx) => {
                  const rowSum = row.reduce((a, b) => a + b, 0) || 1;
                  return (
                    <tr key={cm.labels[rIdx]}>
                      <td className="p-2 text-left font-semibold text-slate-700">{cm.labels[rIdx]}</td>
                      {row.map((cell, cIdx) => {
                        const ratio = cell / rowSum;
                        const bgCls =
                          rIdx === cIdx
                            ? "bg-blue-600 text-white font-bold"
                            : cell > 0
                            ? "bg-amber-100 text-amber-900 font-semibold"
                            : "bg-slate-50 text-slate-400";
                        return (
                          <td
                            key={cIdx}
                            title={`${cm.labels[rIdx]} predicted as ${cm.labels[cIdx]}: ${cell} (${(ratio * 100).toFixed(1)}%)`}
                            className={`rounded-md p-2.5 ${bgCls}`}
                          >
                            {cell}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-7">
          <h2 className="text-sm font-bold text-slate-900">
            Held-Out Permutation Feature Importance (Input Feature Level)
          </h2>
          <div className="mt-2 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={cls.permutation_importance.slice(0, 8)}
                layout="vertical"
                margin={{ top: 5, right: 20, left: 40, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="label" width={180} tick={{ fontSize: 10 }} />
                <Tooltip formatter={(val: unknown) => [Number(val).toFixed(4), "Macro F1 Drop"]} />
                <Bar dataKey="importance_mean" fill="#2563eb" radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Unit VI: Learning Curve & Validation Curve */}
      {cls.learning_curve && cls.validation_curve ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">Syllabus Unit VI — Learning Curve (Historical Window)</h2>
            <div className="mt-2 h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={cls.learning_curve}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="train_rows" tick={{ fontSize: 10 }} label={{ value: "Training rows", position: "insideBottom", offset: -2, fontSize: 10 }} />
                  <YAxis domain={[0.4, 1.02]} tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(val: unknown, name: string) => [Number(val).toFixed(4), name]} />
                  <Line type="monotone" dataKey="train_macro_f1" name="Train Macro F1" stroke="#0f172a" strokeWidth={2} isAnimationActive={false} />
                  <Line type="monotone" dataKey="test_macro_f1" name="Test Macro F1" stroke="#2563eb" strokeWidth={2} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">Syllabus Unit VI — Validation Curve (DecisionTree max_depth)</h2>
            <div className="mt-2 h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={cls.validation_curve}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="param_value" tick={{ fontSize: 10 }} />
                  <YAxis domain={[0.4, 1.02]} tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(val: unknown, name: string) => [Number(val).toFixed(4), name]} />
                  <Line type="monotone" dataKey="train_macro_f1" name="Train Macro F1" stroke="#0f172a" strokeWidth={2} isAnimationActive={false} />
                  <Line type="monotone" dataKey="val_macro_f1" name="CV Val Macro F1" stroke="#f59e0b" strokeWidth={2} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : null}

      {/* Regression + Queue Replay */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-sm">
          <h2 className="text-sm font-bold text-slate-900">
            Syllabus Unit IV — 30-Day Longitudinal Regression Comparison
          </h2>
          {reg.models ? (
            <table className="mt-3 w-full text-left">
              <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="py-2">Model</th>
                  <th className="py-2 text-right">Val MAE (mm)</th>
                  <th className="py-2 text-right">Test MAE (mm)</th>
                  <th className="py-2 text-right">Test RMSE (mm)</th>
                  <th className="py-2 text-right">Worsening MAE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {Object.entries(reg.models).map(([name, st]) => (
                  <tr key={name} className={name === reg.selected_model ? "bg-blue-50/70 font-semibold" : ""}>
                    <td className="py-2">{name}</td>
                    <td className="py-2 text-right">{st.val_mae_mm?.toFixed(3) ?? "—"}</td>
                    <td className="py-2 text-right">{st.mae_mm?.toFixed(3) ?? "—"}</td>
                    <td className="py-2 text-right">{st.rmse_mm?.toFixed(3) ?? "—"}</td>
                    <td className="py-2 text-right">{st.worsening_mae_mm?.toFixed(3) ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="mt-2 text-slate-500">Insufficient regression pairs.</p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-sm">
          <h2 className="text-sm font-bold text-slate-900">
            Priority Queue Replay (Fixed Capacity K={qr?.capacity_k ?? 6})
          </h2>
          {qr && qr.policy_capture_rate !== undefined ? (
            <div className="mt-3 space-y-2">
              <p className="text-slate-600">{qr.outcome_definition}</p>
              <div className="grid grid-cols-2 gap-3 pt-1 tabular-nums">
                <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3">
                  <div className="text-[11px] text-slate-500">Priority Policy Capture</div>
                  <div className="mt-1 text-xl font-extrabold text-blue-900">
                    {(qr.policy_capture_rate * 100).toFixed(1)}%
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {qr.policy_priority_captured} / {qr.total_verified_priority_cases} cases
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Severity-Only Baseline</div>
                  <div className="mt-1 text-xl font-extrabold text-slate-800">
                    {((qr.severity_only_capture_rate || 0) * 100).toFixed(1)}%
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {qr.severity_only_priority_captured} / {qr.total_verified_priority_cases} cases
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-slate-500">Queue replay unavailable for this snapshot.</p>
          )}
        </div>
      </div>

      {/* Unit I EDA Diagnostic Gallery */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-bold text-slate-900">
          Syllabus Unit I — Exploratory Data Analysis Diagnostics
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Generated from the active model bundle snapshot (class balance, feature missingness, repeat-visit intervals, and correlations).
        </p>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {[
            { file: "eda_class_distribution.png", title: "Class Distribution" },
            { file: "eda_missingness.png", title: "Feature Missingness" },
            { file: "eda_repeat_intervals.png", title: "Repeat-Visit Intervals" },
            { file: "eda_feature_correlations.png", title: "Feature Correlations" },
          ].map((plot) => (
            <div key={plot.file} className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-2">
              <div className="mb-1 text-xs font-semibold text-slate-700">{plot.title}</div>
              <img
                src={`/api/v1/models/active/eda/${plot.file}`}
                alt={plot.title}
                className="w-full rounded bg-white object-contain"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
