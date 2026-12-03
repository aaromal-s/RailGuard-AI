import { Printer, X } from "lucide-react";
import { formatChainage, formatMm, formatUtcDate, type MaintenanceQueueItem, type SegmentSummary, type WorkOrder } from "../lib/api";
import { computeCompositeRiskIndex, computeTqiScore, computeTsrAdvisory } from "../lib/trackEngineering";
import type { RecentVisionSummary } from "../lib/railguardService";

interface Props {
  corridorLabel: string;
  segments: SegmentSummary[];
  prioritySegments: MaintenanceQueueItem[];
  workOrders: WorkOrder[];
  visionBySegment: Record<string, RecentVisionSummary>;
  onClose: () => void;
}

export function ExecutiveBriefModal({
  corridorLabel,
  segments,
  prioritySegments,
  workOrders,
  visionBySegment,
  onClose,
}: Props) {
  const highCount = segments.filter((s) => s.latest.effective_grade === "High").length;
  const avgLong =
    segments.length > 0
      ? segments.reduce((acc, s) => acc + (s.latest.observed_longitudinal_mm ?? 6.8), 0) / segments.length
      : 6.8;
  const corridorTqi = computeTqiScore(avgLong);
  const tsrAlerts = segments.filter((s) => computeTsrAdvisory(s).restricted);
  const avgCtri =
    segments.length > 0
      ? Math.round(
          segments.reduce(
            (acc, s) => acc + computeCompositeRiskIndex(s, visionBySegment[s.segment_code]).score,
            0
          ) / segments.length
        )
      : 0;
  const openWos = workOrders.filter((w) => w.status !== "Closed");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#0C0A09]/80 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-label="Corridor Shift Handover PDF Brief"
        className="print-sheet liquid-glass-dark animate-fade-up w-full max-w-3xl rounded-2xl border border-stone-700 p-6 shadow-2xl"
      >
        <div className="no-print mb-4 flex items-center justify-between border-b border-stone-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-[#F8FAFC]">Executive Shift Handover Brief</h2>
            <p className="text-xs text-slate-400">Print-ready engineering summary (Save as PDF via browser dialog)</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#EA580C]"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close brief modal"
              className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-slate-300 hover:text-[#F8FAFC]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Report Body */}
        <div className="space-y-5 text-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-800 pb-3">
            <div>
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FACC15]">
                RailGuard AI · EN 13848 Track Integrity Report
              </div>
              <h3 className="mt-0.5 text-lg font-bold text-[#F8FAFC]">{corridorLabel} Corridor Briefing</h3>
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              Generated {new Date().toISOString().slice(0, 16).replace("T", " ")} UTC
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-stone-800 bg-[#14110F] p-3">
              <div className="text-[10px] uppercase text-slate-400">Corridor TQI</div>
              <div className="mt-1 text-2xl font-bold text-[#FACC15]">{corridorTqi} / 10</div>
            </div>
            <div className="rounded-xl border border-stone-800 bg-[#14110F] p-3">
              <div className="text-[10px] uppercase text-slate-400">Avg Composite Risk</div>
              <div className="mt-1 text-2xl font-bold text-[#F97316]">{avgCtri} / 100</div>
            </div>
            <div className="rounded-xl border border-stone-800 bg-[#14110F] p-3">
              <div className="text-[10px] uppercase text-slate-400">High Severity / TSR</div>
              <div className="mt-1 text-2xl font-bold text-red-400">
                {highCount} / {tsrAlerts.length}
              </div>
            </div>
            <div className="rounded-xl border border-stone-800 bg-[#14110F] p-3">
              <div className="text-[10px] uppercase text-slate-400">Open Work Orders</div>
              <div className="mt-1 text-2xl font-bold text-[#F8FAFC]">{openWos.length}</div>
            </div>
          </div>

          <div>
            <h4 className="mb-2 font-bold uppercase tracking-wider text-slate-300">
              Priority P1 Segments & Temporary Speed Advisories
            </h4>
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="border-b border-stone-800 text-slate-400">
                <tr>
                  <th className="py-1.5 pr-2">Segment</th>
                  <th className="py-1.5 pr-2">Chainage</th>
                  <th className="py-1.5 pr-2">Severity</th>
                  <th className="py-1.5 pr-2 text-right">Longitudinal</th>
                  <th className="py-1.5 pr-2">TSR Advisory</th>
                  <th className="py-1.5">Last Observed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-800/70">
                {prioritySegments.slice(0, 6).map((row) => {
                  const fullSeg = segments.find((s) => s.id === row.segment_id);
                  const tsr = fullSeg ? computeTsrAdvisory(fullSeg) : null;
                  return (
                    <tr key={row.segment_id}>
                      <td className="py-1.5 pr-2 font-mono font-semibold text-[#FACC15]">{row.segment_code}</td>
                      <td className="py-1.5 pr-2 font-mono text-slate-300">
                        {formatChainage(row.start_chainage_m, row.end_chainage_m)}
                      </td>
                      <td className="py-1.5 pr-2 font-semibold text-red-400">{row.effective_grade || "—"}</td>
                      <td className="py-1.5 pr-2 text-right font-mono">{formatMm(row.observed_longitudinal_mm)}</td>
                      <td className="py-1.5 pr-2 font-mono text-[#F97316]">{tsr?.label || "—"}</td>
                      <td className="py-1.5 text-slate-400">{formatUtcDate(row.observed_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
