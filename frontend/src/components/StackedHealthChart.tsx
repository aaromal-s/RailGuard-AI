import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CorridorTimelineResponse } from "../lib/railguardService";

export function StackedHealthChart({ timeline }: { timeline?: CorridorTimelineResponse }) {
  const periods = timeline?.periods || [];
  const data = periods.map((p) => {
    const snap = timeline!.snapshots[p];
    const normal = snap?.summary.normal ?? 0;
    const warning = snap?.summary.warning ?? 0;
    const high = snap?.summary.high ?? 0;
    const total = Math.max(1, normal + warning + high);
    return {
      period: p,
      Normal: Math.round((normal / total) * 100),
      Warning: Math.round((warning / total) * 100),
      Critical: Math.max(0, 100 - Math.round((normal / total) * 100) - Math.round((warning / total) * 100)),
    };
  });

  if (data.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-xs text-slate-400">
        No monthly health history available.
      </div>
    );
  }

  const latest = data[data.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" />
          Normal <strong className="tabular-nums text-slate-100">{latest.Normal}%</strong>
        </span>
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
          <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
          At Risk (Low/Mod) <strong className="tabular-nums text-slate-100">{latest.Warning}%</strong>
        </span>
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
          <span className="h-2.5 w-2.5 rounded-sm bg-red-600" />
          Poor / Critical <strong className="tabular-nums text-slate-100">{latest.Critical}%</strong>
        </span>
      </div>
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
            <XAxis dataKey="period" tick={{ fontSize: 10 }} />
            <YAxis unit="%" domain={[0, 100]} tick={{ fontSize: 10 }} />
            <Tooltip formatter={(val: unknown, name: unknown) => [`${val}%`, String(name)]} />
            <Bar dataKey="Normal" stackId="health" fill="#16a34a" isAnimationActive={false} />
            <Bar dataKey="Warning" stackId="health" fill="#f59e0b" isAnimationActive={false} />
            <Bar dataKey="Critical" stackId="health" fill="#dc2626" radius={[3, 3, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
