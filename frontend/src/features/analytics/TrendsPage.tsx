import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiRequest, type Corridor } from "../../lib/api";
import { ErrorState, LoadingState } from "../../components/DataState";

interface CorridorForecastResponse {
  corridor_id: number;
  corridor_code: string;
  corridor_name: string;
  generated_at?: string;
  period_unit?: string;
  status: string;
  status_reason: string;
  observed_periods: number;
  coverage_ratio: number;
  observed_series: Array<{
    period: string;
    median_mm: number;
    p90_mm: number;
    observed_segments: number;
    coverage_ratio: number;
  }>;
  forecast_series: Array<{
    period: string;
    forecast_mm: number;
    ci_lower_mm: number;
    ci_upper_mm: number;
    model: string;
  }>;
  backtest_metrics: {
    selected_model?: string;
    arima_order?: number[];
    trailing_ma_3?: { mae_mm: number; rmse_mm: number };
    arima?: { mae_mm: number; rmse_mm: number };
    sarima_note?: string;
  };
}

export function TrendsPage() {
  const [showP90, setShowP90] = useState(true);
  const [showCi, setShowCi] = useState(true);

  const corridorsQuery = useQuery({
    queryKey: ["corridors"],
    queryFn: () => apiRequest<Corridor[]>("/corridors"),
  });

  const corridorId = corridorsQuery.data?.[0]?.id;
  const forecastQuery = useQuery({
    queryKey: ["corridor-forecast", corridorId],
    queryFn: () => apiRequest<CorridorForecastResponse>(`/corridors/${corridorId}/forecast`),
    enabled: Boolean(corridorId),
  });

  if (corridorsQuery.isLoading || forecastQuery.isLoading) {
    return <LoadingState label="Loading corridor time-series trend..." />;
  }
  if (forecastQuery.isError) {
    return <ErrorState message={(forecastQuery.error as Error).message} onRetry={() => forecastQuery.refetch()} />;
  }

  const data = forecastQuery.data!;
  const chartData = [
    ...data.observed_series.map((o) => ({
      period: o.period,
      observed_median_mm: o.median_mm,
      p90_mm: o.p90_mm,
      coverage_pct: Math.round(o.coverage_ratio * 100),
      observed_segments: o.observed_segments,
      forecast_mm: null as number | null,
      ci_range: null as [number, number] | null,
    })),
    ...data.forecast_series.map((f) => ({
      period: f.period,
      observed_median_mm: null as number | null,
      p90_mm: null as number | null,
      coverage_pct: null as number | null,
      observed_segments: null as number | null,
      forecast_mm: f.forecast_mm,
      ci_range: [f.ci_lower_mm, f.ci_upper_mm] as [number, number],
    })),
  ];

  const bt = data.backtest_metrics || {};

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-100">
          Corridor Trend &amp; Time-Series Forecast
        </h1>
        <p className="mt-0.5 text-xs text-slate-400">
          {data.corridor_code} — {data.corridor_name} · Monthly panel median (max 1 comparable reading per segment per month).
        </p>
      </div>

      {/* Status & KPIs */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-3.5 shadow-sm">
          <div className="text-[11px] text-slate-400">Observed Monthly Periods</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">{data.observed_periods}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-3.5 shadow-sm">
          <div className="text-[11px] text-slate-400">Mean Panel Coverage</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">{(data.coverage_ratio * 100).toFixed(1)}%</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-3.5 shadow-sm">
          <div className="text-[11px] text-slate-400">Selected Time-Series Model</div>
          <div className="mt-1 text-base font-extrabold text-blue-700">{bt.selected_model || data.status}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-3.5 shadow-sm">
          <div className="text-[11px] text-slate-400">ARIMA vs Moving Avg (MAE)</div>
          <div className="mt-1 text-base font-extrabold tabular-nums text-slate-100">
            {bt.arima ? `${bt.arima.mae_mm.toFixed(3)} mm` : "—"} vs{" "}
            {bt.trailing_ma_3 ? `${bt.trailing_ma_3.mae_mm.toFixed(3)} mm` : "—"}
          </div>
        </div>
      </div>

      {data.status !== "available" ? (
        <div className="rounded-xl border border-amber-500/35 bg-amber-950/45 p-4 text-xs text-amber-300">
          <strong>Insufficient history for reliable corridor forecast:</strong> {data.status_reason}
        </div>
      ) : (
        <div className="rounded-xl border border-sky-500/35 bg-sky-950/50 p-3.5 text-xs text-blue-950">
          {data.status_reason} {bt.sarima_note ? `(${bt.sarima_note})` : ""}
        </div>
      )}

      {/* Recharts Trajectory with Interactive Series Toggles */}
      <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-100">
            Corridor Median Longitudinal Level &amp; 3-Month Forecast (mm)
          </h2>
          <div className="flex flex-wrap gap-3 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-300">
              <input
                type="checkbox"
                checked={showP90}
                onChange={(e) => setShowP90(e.target.checked)}
                className="rounded border-slate-700 text-blue-600"
              />
              <span>Show 90th Percentile</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-300">
              <input
                type="checkbox"
                checked={showCi}
                onChange={(e) => setShowCi(e.target.checked)}
                className="rounded border-slate-700 text-blue-600"
              />
              <span>Show 95% Interval</span>
            </label>
          </div>
        </div>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="period" tick={{ fontSize: 11 }} />
              <YAxis unit=" mm" tick={{ fontSize: 11 }} domain={[0, "auto"]} />
              <Tooltip
                formatter={(value: unknown, name: string) => {
                  if (Array.isArray(value)) {
                    return [`${Number(value[0]).toFixed(2)} – ${Number(value[1]).toFixed(2)} mm`, name];
                  }
                  if (name === "coverage_pct") return [`${value}%`, "Panel coverage"];
                  return [`${Number(value).toFixed(2)} mm`, name];
                }}
              />
              {showCi ? (
                <Area
                  type="monotone"
                  dataKey="ci_range"
                  name="95% Forecast Interval"
                  stroke="none"
                  fill="#93c5fd"
                  fillOpacity={0.35}
                  isAnimationActive={false}
                />
              ) : null}
              <Line
                type="monotone"
                dataKey="observed_median_mm"
                name="Observed Corridor Median"
                stroke="#38BDF8"
                strokeWidth={2.5}
                dot={{ r: 3 }}
                isAnimationActive={false}
              />
              {showP90 ? (
                <Line
                  type="monotone"
                  dataKey="p90_mm"
                  name="Observed 90th Percentile"
                  stroke="#94a3b8"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
              ) : null}
              <Line
                type="monotone"
                dataKey="forecast_mm"
                name="Forecasted Median"
                stroke="#2563eb"
                strokeWidth={2.5}
                strokeDasharray="5 3"
                dot={{ r: 4 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Monthly Panel Coverage Chart */}
      <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm">
        <h2 className="mb-2 text-sm font-bold text-slate-100">Monthly Observed Panel Coverage (%)</h2>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.observed_series.map((o) => ({ period: o.period, coverage_pct: Math.round(o.coverage_ratio * 100) }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="period" tick={{ fontSize: 10 }} />
              <YAxis unit="%" domain={[0, 100]} tick={{ fontSize: 10 }} />
              <Tooltip formatter={(val: unknown) => [`${val}%`, "Panel Coverage"]} />
              <Bar dataKey="coverage_pct" fill="#2563eb" radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Backtest Table */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 text-xs shadow-sm">
          <h2 className="text-sm font-bold text-slate-100">Rolling-Origin Backtest Comparison</h2>
          <table className="mt-3 w-full text-left">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2">Model</th>
                <th className="py-2 text-right">MAE (mm)</th>
                <th className="py-2 text-right">RMSE (mm)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 tabular-nums">
              <tr>
                <td className="py-2 font-medium">Trailing Moving Average (3 months)</td>
                <td className="py-2 text-right">{bt.trailing_ma_3?.mae_mm.toFixed(4) ?? "—"}</td>
                <td className="py-2 text-right">{bt.trailing_ma_3?.rmse_mm.toFixed(4) ?? "—"}</td>
              </tr>
              <tr>
                <td className="py-2 font-semibold text-sky-300">
                  ARIMA {bt.arima_order ? `(${bt.arima_order.join(",")})` : ""}
                </td>
                <td className="py-2 text-right font-semibold">{bt.arima?.mae_mm.toFixed(4) ?? "—"}</td>
                <td className="py-2 text-right font-semibold">{bt.arima?.rmse_mm.toFixed(4) ?? "—"}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 text-xs shadow-sm">
          <h2 className="text-sm font-bold text-slate-100">Forward Corridor Forecast Table</h2>
          {data.forecast_series.length === 0 ? (
            <p className="mt-2 text-slate-400">No forward forecast available under current coverage criteria.</p>
          ) : (
            <table className="mt-3 w-full text-left">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2">Period</th>
                  <th className="py-2 text-right">Forecast (mm)</th>
                  <th className="py-2 text-right">95% CI (mm)</th>
                  <th className="py-2 text-right">Model</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 tabular-nums">
                {data.forecast_series.map((f) => (
                  <tr key={f.period}>
                    <td className="py-2 font-medium">{f.period}</td>
                    <td className="py-2 text-right font-semibold">{f.forecast_mm.toFixed(2)} mm</td>
                    <td className="py-2 text-right text-slate-400">
                      [{f.ci_lower_mm.toFixed(2)}, {f.ci_upper_mm.toFixed(2)}]
                    </td>
                    <td className="py-2 text-right">{f.model}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
