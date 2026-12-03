import { Link } from "react-router-dom";
import { CalendarClock, Wrench } from "lucide-react";
import { formatUtcDate, type WorkOrder } from "../lib/api";
import { useWorkspaceFilters } from "../app/FilterContext";
import { WorkOrderStatusBadge } from "./StatusBadge";

const PRIORITY_COLOR: Record<string, string> = {
  High: "border-l-4 border-l-red-500 bg-red-950/35",
  Moderate: "border-l-4 border-l-amber-500 bg-amber-950/30",
  Low: "border-l-4 border-l-sky-500 bg-sky-950/30",
  Normal: "border-l-4 border-l-emerald-500 bg-emerald-950/25",
};

export function RepairDispatchTimeline({ workOrders }: { workOrders: WorkOrder[] }) {
  const { buildQueryString } = useWorkspaceFilters();
  const qs = buildQueryString();

  const active = workOrders.filter((w) => w.status !== "Closed").slice(0, 8);
  const closed = workOrders.filter((w) => w.status === "Closed").slice(0, 4);

  const byTrack = active.reduce<Record<string, WorkOrder[]>>((acc, wo) => {
    const tr = wo.track_code || "CORR";
    (acc[tr] = acc[tr] || []).push(wo);
    return acc;
  }, {});
  const trackKeys = Object.keys(byTrack).sort();

  const buckets = ["Open", "Assigned", "In Progress"] as const;

  return (
    <div className="liquid-glass animate-fade-up rounded-2xl p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#F8FAFC]">
            <CalendarClock className="h-4 w-4 text-[#FACC15]" />
            <span>Maintenance Gang &amp; Repair Dispatch Schedule</span>
          </h2>
          <p className="text-[11px] text-slate-400">
            Active work orders mapped by track corridor and execution stage ({active.length} active ·{" "}
            {workOrders.length - active.length} closed)
          </p>
        </div>
        <Link
          to={`/app/maintenance/work-orders${qs}`}
          className="text-xs font-semibold text-[#FACC15] hover:underline"
        >
          Manage All Work Orders →
        </Link>
      </div>

      {active.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-800 bg-stone-900/50 p-6 text-center text-xs text-slate-400">
          All scheduled work orders are currently closed. Dispatch a new order from the Priority Queue or Segment Drawer.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-stone-800 bg-[#0C0A09]/80">
          <div className="grid min-w-[640px] grid-cols-12 border-b border-stone-800 bg-stone-900/90 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <div className="col-span-2">Track Gang</div>
            <div className="col-span-3">Queued / Open</div>
            <div className="col-span-4">Assigned Crew</div>
            <div className="col-span-3">In Progress</div>
          </div>
          <div className="divide-y divide-stone-800/80">
            {trackKeys.map((tr) => (
              <div key={tr} className="grid min-w-[640px] grid-cols-12 items-start gap-2 px-3 py-2.5">
                <div className="col-span-2 pt-1">
                  <span className="inline-flex items-center gap-1 rounded bg-stone-800 px-2 py-0.5 font-mono text-[11px] font-bold text-[#F8FAFC]">
                    <Wrench className="h-3 w-3 text-[#FACC15]" />
                    TRACK {tr}
                  </span>
                </div>
                {buckets.map((stage, idx) => {
                  const colSpan = idx === 1 ? "col-span-4" : "col-span-3";
                  const stageItems = byTrack[tr].filter((w) => w.status === stage);
                  return (
                    <div key={stage} className={`${colSpan} space-y-1.5`}>
                      {stageItems.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-stone-800/80 px-2 py-2 text-center text-[10px] text-slate-600">
                          —
                        </div>
                      ) : (
                        stageItems.map((wo) => (
                          <Link
                            key={wo.id}
                            to={`/app/maintenance/work-orders/${wo.id}${qs}`}
                            className={`block rounded-lg border border-stone-800 px-2.5 py-2 text-xs transition hover:border-[#FACC15]/60 ${
                              PRIORITY_COLOR[wo.priority_grade_snapshot] || PRIORITY_COLOR.Normal
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono text-[11px] font-bold text-[#FACC15]">
                                #{wo.id} · {wo.segment_code}
                              </span>
                              <WorkOrderStatusBadge status={wo.status} />
                            </div>
                            <div className="mt-1 truncate text-[11px] font-medium text-slate-200">
                              {wo.title}
                            </div>
                            <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-400">
                              <span>{wo.assigned_to_name || "Unassigned"}</span>
                              <span>Due: {wo.due_date ? formatUtcDate(wo.due_date) : "TBD"}</span>
                            </div>
                          </Link>
                        ))
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {closed.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
          <span className="font-semibold text-slate-300">Recently Completed:</span>
          {closed.map((wo) => (
            <Link
              key={wo.id}
              to={`/app/maintenance/work-orders/${wo.id}${qs}`}
              className="rounded-full border border-emerald-500/30 bg-emerald-950/40 px-2.5 py-0.5 font-mono text-[10px] text-emerald-300 hover:border-emerald-400"
            >
              #{wo.id} {wo.segment_code} ({wo.geometry_changed ? "Geometry Reset" : "Closed"})
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
