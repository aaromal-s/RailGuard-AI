import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Gauge,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Wrench,
  Zap,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "../../app/AuthContext";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ErrorState, LoadingState } from "../../components/DataState";
import { SeverityBadge } from "../../components/SeverityBadge";
import { ApiError, formatChainage } from "../../lib/api";
import {
  railguardService,
  type PossessionDispatchResponse,
  type SimulationStrategy,
} from "../../lib/railguardService";

const STRATEGY_META: Array<{
  id: SimulationStrategy;
  label: string;
  desc: string;
}> = [
  {
    id: "risk_reduction",
    label: "Maximize Risk Reduction",
    desc: "Prioritizes highest CTRI (geometry + vision) & MGT exposure per hour",
  },
  {
    id: "speed_recovery",
    label: "Recover Line Speed (TSR)",
    desc: "Eliminates 40/60/80 km/h speed bottlenecks for max transit time saved",
  },
  {
    id: "prevent_drift",
    label: "Halt 30-Day Drift",
    desc: "Targets fastest deteriorating segments to suppress 30-day growth",
  },
];

export function PossessionSimulatorPage() {
  const { user } = useAuth();
  const { corridor, track, buildQueryString } = useWorkspaceFilters();
  const queryClient = useQueryClient();
  const qs = buildQueryString();

  const [possessionHours, setPossessionHours] = useState(6.0);
  const [maxBudgetK, setMaxBudgetK] = useState(60);
  const [strategy, setStrategy] = useState<SimulationStrategy>("risk_reduction");
  const [includeOpenWo, setIncludeOpenWo] = useState(false);
  const [manualIds, setManualIds] = useState<number[] | null>(null);
  const [plannerNote, setPlannerNote] = useState("");
  const [dispatchResult, setDispatchResult] = useState<PossessionDispatchResponse | null>(null);
  const [dispatchErr, setDispatchErr] = useState<string | null>(null);

  const canDispatch = user?.role === "planner" || user?.role === "admin";

  const simQuery = useQuery({
    queryKey: [
      "possession-simulation",
      corridor,
      track,
      possessionHours,
      maxBudgetK,
      strategy,
      includeOpenWo,
      manualIds,
    ],
    queryFn: () =>
      railguardService.simulatePossessionPlan({
        corridor: corridor || undefined,
        track: track || undefined,
        possession_hours: possessionHours,
        max_budget_k: maxBudgetK,
        strategy,
        include_with_open_wo: includeOpenWo,
        selected_segment_ids: manualIds,
      }),
    placeholderData: (prev) => prev,
  });

  const dispatchMutation = useMutation({
    mutationFn: (segmentIds: number[]) =>
      railguardService.dispatchPossessionPlan({
        segment_ids: segmentIds,
        strategy,
        possession_hours: possessionHours,
        note: plannerNote || undefined,
      }),
    onSuccess: (res) => {
      setDispatchErr(null);
      setDispatchResult(res);
      queryClient.invalidateQueries({ queryKey: ["possession-simulation"] });
      queryClient.invalidateQueries({ queryKey: ["maintenance-queue"] });
      queryClient.invalidateQueries({ queryKey: ["work-orders"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err) => {
      setDispatchResult(null);
      setDispatchErr(err instanceof ApiError ? err.message : "Failed to dispatch possession work orders");
    },
  });

  const sim = simQuery.data;

  const selectedSegments = useMemo(
    () => (sim?.segments || []).filter((s) => s.selected),
    [sim?.segments]
  );
  const dispatchableIds = useMemo(
    () => selectedSegments.filter((s) => !s.open_work_order_id).map((s) => s.segment_id),
    [selectedSegments]
  );

  const barChartData = useMemo(() => {
    const source = selectedSegments.length > 0 ? selectedSegments : (sim?.segments || []).slice(0, 6);
    return source.slice(0, 8).map((s) => ({
      code: s.segment_code.replace(`${s.corridor_code}-`, ""),
      beforeMm: s.before_longitudinal_mm,
      afterMm: s.selected ? s.after_longitudinal_mm : s.before_longitudinal_mm,
    }));
  }, [selectedSegments, sim?.segments]);

  const toggleSegment = (segId: number) => {
    if (!sim) return;
    const base = manualIds ?? sim.segments.filter((s) => s.selected).map((s) => s.segment_id);
    const next = base.includes(segId) ? base.filter((id) => id !== segId) : [...base, segId];
    setManualIds(next);
    setDispatchResult(null);
  };

  const resetToOptimal = () => {
    setManualIds(null);
    setDispatchResult(null);
  };

  const handleExportCsv = () => {
    if (!sim) return;
    railguardService.exportRowsToCsv(
      `railguard_possession_plan_${sim.corridor_code}_${sim.strategy}.csv`,
      [
        "Selected",
        "Segment Code",
        "Track",
        "Chainage",
        "Track Type",
        "Current Grade",
        "Projected Grade",
        "Intervention",
        "Est Hours",
        "Est Cost ($k)",
        "Before Long (mm)",
        "After Long (mm)",
        "Before Speed (km/h)",
        "After Speed (km/h)",
        "TQI Gain",
        "CTRI Reduction",
        "Open Work Order",
      ],
      sim.segments.map((s) => [
        s.selected ? "YES" : "NO",
        s.segment_code,
        s.track_code,
        formatChainage(s.start_chainage_m, s.end_chainage_m),
        s.track_type,
        s.effective_grade,
        s.after_grade,
        s.intervention_type,
        s.estimated_hours,
        s.estimated_cost_k,
        s.before_longitudinal_mm,
        s.after_longitudinal_mm,
        s.before_speed_kmh,
        s.after_speed_kmh,
        s.tqi_gain,
        s.ctri_reduction,
        s.open_work_order_id ? `WO #${s.open_work_order_id} (${s.open_work_order_status})` : "None",
      ])
    );
  };

  if (simQuery.isLoading && !sim) {
    return <LoadingState label="Initializing Possession & Tamping Simulator..." />;
  }
  if (simQuery.isError && !sim) {
    return <ErrorState message={(simQuery.error as Error).message} onRetry={() => simQuery.refetch()} />;
  }
  if (!sim) return null;

  const overHours = sim.delta.hours_used > sim.delta.possession_hours_limit + 0.01;
  const overBudget = sim.delta.budget_used_k > sim.delta.max_budget_k + 0.01;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="liquid-glass animate-fade-up flex flex-wrap items-start justify-between gap-4 rounded-2xl p-5 shadow-sm">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-950/50 px-2.5 py-0.5 text-[11px] font-semibold text-[#FACC15]">
            <SlidersHorizontal className="h-3 w-3" />
            <span>What-If Night Possession &amp; Tamping Planner</span>
          </div>
          <h1 className="mt-2 text-xl font-bold tracking-tight text-[#F8FAFC]">
            Possession &amp; Tamping Simulator
          </h1>
          <p className="mt-0.5 max-w-2xl text-xs text-slate-400">
            Optimize limited track-possession windows and gang budgets on{" "}
            <strong className="text-slate-200">{sim.corridor_code}</strong>
            {sim.track_filter ? ` (Track ${sim.track_filter})` : ""} — simulate EN 13848 speed-restriction recovery,
            TQI lift, and 30-day deterioration suppression before dispatching work orders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800/80"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Plan CSV</span>
          </button>

          {canDispatch ? (
            <button
              type="button"
              disabled={dispatchableIds.length === 0 || dispatchMutation.isPending}
              onClick={() => dispatchMutation.mutate(dispatchableIds)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0369A1] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>
                {dispatchMutation.isPending
                  ? "Dispatching..."
                  : `Dispatch ${dispatchableIds.length} Work Order${dispatchableIds.length === 1 ? "" : "s"}`}
              </span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-950/45 px-3 py-2 text-[11px] font-medium text-amber-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Read-only Simulation (Planner/Admin dispatches WOs)</span>
            </span>
          )}
        </div>
      </div>

      {/* Dispatch feedback banners */}
      {dispatchErr ? <ErrorState message={dispatchErr} /> : null}
      {dispatchResult ? (
        <div className="liquid-glass animate-fade-up flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-950/35 px-4 py-3 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              Created <strong>{dispatchResult.created_count}</strong> work order(s) for tonight&apos;s possession
              {dispatchResult.skipped_count > 0
                ? ` (${dispatchResult.skipped_count} skipped because an open WO already existed)`
                : "."}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {dispatchResult.created_work_orders.map((wo) => (
              <Link
                key={wo.id}
                to={`/app/maintenance/work-orders/${wo.id}${qs}`}
                className="rounded-md border border-emerald-500/40 bg-emerald-900/40 px-2 py-1 font-mono text-[11px] font-semibold text-emerald-200 hover:bg-emerald-800/60"
              >
                WO #{wo.id} · {wo.segment_code}
              </Link>
            ))}
            <Link
              to={`/app/maintenance/work-orders${qs}`}
              className="ml-1 font-semibold text-[#FACC15] hover:underline"
            >
              View All Work Orders →
            </Link>
          </div>
        </div>
      ) : null}

      {/* Controls Panel */}
      <div className="liquid-glass animate-fade-up rounded-2xl p-4 shadow-sm">
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Sliders */}
          <div className="space-y-3 lg:col-span-5">
            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="possession-hours-slider" className="font-semibold text-slate-200">
                  Night Possession Window
                </label>
                <span className="font-mono font-bold tabular-nums text-[#FACC15]">
                  {possessionHours.toFixed(1)} hrs
                </span>
              </div>
              <input
                id="possession-hours-slider"
                type="range"
                min={2}
                max={16}
                step={0.5}
                value={possessionHours}
                onChange={(e) => {
                  setPossessionHours(Number(e.target.value));
                  setManualIds(null);
                }}
                className="mt-1.5 w-full accent-[#0EA5E9]"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>2h (Spot)</span>
                <span>6h (Standard Night Block)</span>
                <span>16h (Weekend Mega-Block)</span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="budget-slider" className="font-semibold text-slate-200">
                  Crew &amp; Equipment Budget Cap
                </label>
                <span className="font-mono font-bold tabular-nums text-[#FACC15]">${maxBudgetK}k</span>
              </div>
              <input
                id="budget-slider"
                type="range"
                min={15}
                max={150}
                step={5}
                value={maxBudgetK}
                onChange={(e) => {
                  setMaxBudgetK(Number(e.target.value));
                  setManualIds(null);
                }}
                className="mt-1.5 w-full accent-[#F97316]"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>$15k</span>
                <span>$60k</span>
                <span>$150k</span>
              </div>
            </div>
          </div>

          {/* Strategy Selector */}
          <div className="lg:col-span-5">
            <div className="mb-1.5 text-xs font-semibold text-slate-200">Optimization Strategy</div>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              {STRATEGY_META.map((opt) => {
                const active = strategy === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setStrategy(opt.id);
                      setManualIds(null);
                    }}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      active
                        ? "border-[#0EA5E9] bg-[#0284C7]/15 shadow-sm"
                        : "border-slate-800 bg-[#080D16]/70 hover:border-slate-700"
                    }`}
                  >
                    <div className={`text-xs font-bold ${active ? "text-[#FACC15]" : "text-slate-200"}`}>
                      {opt.label}
                    </div>
                    <div className="mt-1 text-[11px] leading-snug text-slate-400">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Options & Planner Note */}
          <div className="flex flex-col justify-between gap-2.5 lg:col-span-2">
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-800 bg-[#080D16]/70 p-2.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={includeOpenWo}
                onChange={(e) => {
                  setIncludeOpenWo(e.target.checked);
                  setManualIds(null);
                }}
                className="mt-0.5 rounded border-slate-700 text-[#0EA5E9]"
              />
              <span>Include segments with existing open WOs</span>
            </label>

            {canDispatch ? (
              <input
                type="text"
                value={plannerNote}
                onChange={(e) => setPlannerNote(e.target.value)}
                placeholder="Shift dispatch note (optional)..."
                className="w-full rounded-lg border border-slate-700 bg-[#080D16] px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-[#0EA5E9] focus:outline-none"
              />
            ) : null}

            {sim.manual_override ? (
              <button
                type="button"
                onClick={resetToOptimal}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/40 px-2.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-900/40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset to Auto-Optimal</span>
              </button>
            ) : (
              <div className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-950/30 px-2.5 py-1.5 text-[11px] font-medium text-sky-300">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Auto-Optimal Schedule</span>
              </div>
            )}
          </div>
        </div>

        {overHours || overBudget ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-950/45 px-3 py-2 text-xs text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Manual selection exceeds configured{" "}
              {overHours ? `possession window (${sim.delta.hours_used.toFixed(1)}h / ${possessionHours.toFixed(1)}h)` : ""}
              {overHours && overBudget ? " and " : ""}
              {overBudget ? `budget cap ($${sim.delta.budget_used_k.toFixed(1)}k / $${maxBudgetK}k)` : ""}.
              Increase constraints or uncheck lower-impact segments below.
            </span>
          </div>
        ) : null}
      </div>

      {/* 4 Impact KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="liquid-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Corridor TQI Lift</span>
            <TrendingUp className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold tabular-nums text-[#F8FAFC]">
              {sim.baseline.avg_tqi.toFixed(1)} → {sim.projected.avg_tqi.toFixed(1)}
            </span>
            <span className="rounded-full bg-emerald-950/70 px-2 py-0.5 font-mono text-xs font-bold text-emerald-400">
              +{sim.delta.tqi_lift.toFixed(2)}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
            Mean long. level {sim.baseline.avg_longitudinal_mm.toFixed(1)} → {sim.projected.avg_longitudinal_mm.toFixed(1)} mm
          </div>
        </div>

        <div className="liquid-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Transit Delay Recovered</span>
            <Gauge className="h-4 w-4 text-[#0EA5E9]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold tabular-nums text-[#F8FAFC]">
              {sim.delta.delay_minutes_saved_per_run.toFixed(2)} min
            </span>
            <span className="text-[11px] font-semibold text-sky-300">/ train run</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
            Lifts <strong>{sim.delta.tsrs_lifted_count}</strong> EN 13848 speed restriction(s) · Min speed{" "}
            {sim.baseline.min_speed_kmh} → {sim.projected.min_speed_kmh} km/h
          </div>
        </div>

        <div className="liquid-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>CTRI Risk Reduction</span>
            <Zap className="h-4 w-4 text-[#FACC15]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold tabular-nums text-[#F8FAFC]">
              -{sim.delta.ctri_reduction_pct.toFixed(1)}%
            </span>
            <span className="rounded-full bg-sky-950/70 px-2 py-0.5 font-mono text-xs font-bold text-[#FACC15]">
              {sim.baseline.avg_ctri.toFixed(0)} → {sim.projected.avg_ctri.toFixed(0)}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
            Resolves <strong>{sim.delta.high_risk_resolved_count}</strong> High-severity segment(s) ·{" "}
            {sim.delta.drift_prevented_mm_total.toFixed(1)} mm 30d drift avoided
          </div>
        </div>

        <div className="liquid-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Possession Utilization</span>
            <Clock className="h-4 w-4 text-[#F97316]" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-2xl font-extrabold tabular-nums text-[#F8FAFC]">
              {sim.delta.hours_used.toFixed(1)}h / {sim.delta.possession_hours_limit.toFixed(1)}h
            </span>
            <span className="font-mono text-xs font-bold tabular-nums text-amber-300">
              ${sim.delta.budget_used_k.toFixed(1)}k / ${sim.delta.max_budget_k.toFixed(0)}k
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all ${overHours ? "bg-red-500" : "bg-[#0EA5E9]"}`}
              style={{ width: `${Math.min(100, sim.delta.hours_utilization_pct)}%` }}
            />
          </div>
          <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
            {sim.delta.selected_count} segment(s) queued ({sim.delta.hours_utilization_pct.toFixed(0)}% window used)
          </div>
        </div>
      </div>

      {/* Before vs After Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="liquid-glass animate-fade-up rounded-2xl p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#F8FAFC]">
                Corridor Speed Profile Recovery (km/h by Chainage)
              </h2>
              <p className="text-[11px] text-slate-400">
                Dashed amber shows active EN 13848 TSR caps; solid emerald shows recovered line speed after possession.
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={sim.chainage_profile} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="chainage_label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                <YAxis domain={[30, 140]} tick={{ fontSize: 11 }} unit=" km/h" width={64} />
                <Tooltip
                  formatter={(value: unknown, name: string) => [`${Number(value ?? 0)} km/h`, name]}
                  labelFormatter={(lbl) => `Chainage ${String(lbl)}`}
                />
                <Line
                  type="stepAfter"
                  dataKey="before_speed_kmh"
                  name="Before TSR Cap"
                  stroke="#F97316"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                />
                <Line
                  type="stepAfter"
                  dataKey="after_speed_kmh"
                  name="After Possession Speed"
                  stroke="#10B981"
                  strokeWidth={2.5}
                  dot={{ r: 2.5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="liquid-glass animate-fade-up rounded-2xl p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#F8FAFC]">
                Target Segment Geometry Reset (Longitudinal mm)
              </h2>
              <p className="text-[11px] text-slate-400">
                Pre-tamping peak longitudinal deviation vs. projected post-possession reset (15 mm EN 13848 alert limit).
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barChartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="code" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 11 }} unit=" mm" width={54} />
                <Tooltip formatter={(value: unknown, name: string) => [`${Number(value ?? 0).toFixed(1)} mm`, name]} />
                <ReferenceLine y={15} stroke="#EF4444" strokeDasharray="4 4" label={{ value: "15 mm High", fill: "#EF4444", fontSize: 10, position: "insideTopRight" }} />
                <Bar dataKey="beforeMm" name="Current Peak (mm)" fill="#F97316" radius={[4, 4, 0, 0]} />
                <Bar dataKey="afterMm" name="Post-Tamping (mm)" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Interactive Possession Gang Manifest Table */}
      <div className="liquid-glass animate-fade-up overflow-hidden rounded-2xl shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-[#F8FAFC]">
              Interactive Possession Gang Manifest ({sim.delta.selected_count} / {sim.segments.length} segments selected)
            </h2>
            <p className="text-[11px] text-slate-400">
              Toggle any segment checkbox to customize tonight&apos;s gang allocation and recalculate corridor projections live.
            </p>
          </div>
          <span className="rounded-full border border-slate-700 bg-[#080D16] px-2.5 py-1 font-mono text-[11px] text-slate-300">
            Strategy: {STRATEGY_META.find((s) => s.id === sim.strategy)?.label}
          </span>
        </div>

        <div className="max-h-[520px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-slate-800 bg-[#080D16] text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="w-10 px-3 py-2.5">Plan</th>
                <th className="px-3 py-2.5">Segment</th>
                <th className="px-3 py-2.5">Severity Reset</th>
                <th className="px-3 py-2.5">Recommended Intervention</th>
                <th className="px-3 py-2.5 text-right">Window / Cost</th>
                <th className="px-3 py-2.5 text-right">Speed Recovery</th>
                <th className="px-3 py-2.5 text-right">TQI / CTRI Delta</th>
                <th className="px-3 py-2.5">WO Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {sim.segments.map((seg) => (
                <tr
                  key={seg.segment_id}
                  className={`transition ${
                    seg.selected ? "bg-[#0284C7]/10 hover:bg-[#0284C7]/15" : "hover:bg-slate-900/60"
                  }`}
                >
                  <td className="px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label={`Include ${seg.segment_code} in possession plan`}
                      checked={seg.selected}
                      onChange={() => toggleSegment(seg.segment_id)}
                      className="h-4 w-4 cursor-pointer rounded border-slate-600 text-[#0EA5E9]"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <Link
                      to={`/app/segments/${seg.segment_id}${qs}`}
                      className="font-mono font-bold text-[#FACC15] hover:underline"
                    >
                      {seg.segment_code}
                    </Link>
                    <div className="text-[11px] tabular-nums text-slate-400">
                      {formatChainage(seg.start_chainage_m, seg.end_chainage_m)} · {seg.track_type}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SeverityBadge grade={seg.effective_grade} />
                      <span className="text-slate-500">→</span>
                      <SeverityBadge grade={seg.after_grade} />
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-slate-200">{seg.intervention_type}</div>
                    <div className="text-[11px] tabular-nums text-slate-400">
                      Long. {seg.before_longitudinal_mm.toFixed(1)} → {seg.after_longitudinal_mm.toFixed(1)} mm
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    <div className="font-semibold text-slate-200">{seg.estimated_hours.toFixed(1)} hrs</div>
                    <div className="text-[11px] text-slate-400">${seg.estimated_cost_k.toFixed(1)}k</div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    <span className={seg.tsr_lifted ? "font-bold text-emerald-400" : "text-slate-300"}>
                      {seg.before_speed_kmh} → {seg.after_speed_kmh} km/h
                    </span>
                    {seg.tsr_lifted ? (
                      <div className="text-[10px] font-semibold text-emerald-400">
                        TSR Lifted (+{seg.delay_saved_min.toFixed(2)}m)
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    <div className="font-semibold text-sky-300">+{seg.tqi_gain.toFixed(1)} TQI</div>
                    <div className="text-[11px] text-amber-300">-{seg.ctri_reduction} CTRI</div>
                  </td>
                  <td className="px-3 py-2.5">
                    {seg.open_work_order_id ? (
                      <Link
                        to={`/app/maintenance/work-orders/${seg.open_work_order_id}${qs}`}
                        className="inline-flex rounded-md border border-sky-500/35 bg-sky-950/50 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#FACC15]"
                      >
                        WO #{seg.open_work_order_id}
                      </Link>
                    ) : (
                      <span className="text-[11px] text-slate-500">Ready to dispatch</span>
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
