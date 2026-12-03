import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Bell, RefreshCw } from "lucide-react";
import { railguardService } from "../lib/railguardService";
import { useWorkspaceFilters } from "../app/FilterContext";

export function NotificationDropdown() {
  const [open, setOpen] = useState(false);
  const { buildQueryString } = useWorkspaceFilters();

  const queueQuery = useQuery({
    queryKey: ["notifications-queue"],
    queryFn: () => railguardService.getMaintenanceQueue(),
    staleTime: 30_000,
  });

  const alerts = (queueQuery.data || [])
    .filter(
      (q) =>
        (q.effective_grade === "High" && q.verification_status === "awaiting_review") ||
        q.forecast_status === "stale_repair"
    )
    .slice(0, 6);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        className="relative rounded-xl border border-stone-800 bg-stone-900/80 p-1.5 text-slate-400 shadow-sm backdrop-blur-md transition hover:bg-stone-800/80 hover:text-[#F8FAFC]"
      >
        <Bell className="h-4 w-4" />
        {alerts.length > 0 ? (
          <span className="animate-rail-pulse absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white shadow">
            {alerts.length}
          </span>
        ) : null}
      </button>

      {open ? (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="liquid-glass animate-fade-up absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-2xl shadow-2xl">
            <div className="flex items-center justify-between border-b border-stone-800 px-3.5 py-2.5">
              <span className="text-xs font-bold text-[#F8FAFC]">Active Track Alerts</span>
              <span className="rounded-full bg-stone-900/80 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                {alerts.length}
              </span>
            </div>
            {alerts.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400">
                No unreviewed critical defects or stale post-repair forecasts.
              </div>
            ) : (
              <ul className="max-h-72 divide-y divide-stone-800 overflow-y-auto">
                {alerts.map((a) => (
                  <li key={a.segment_id}>
                    <Link
                      to={`/app/overview${buildQueryString({ focus_seg: String(a.segment_id) })}`}
                      onClick={() => setOpen(false)}
                      className="flex items-start gap-2.5 px-3.5 py-2.5 text-xs transition hover:bg-stone-900/80"
                    >
                      {a.forecast_status === "stale_repair" ? (
                        <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                      )}
                      <div>
                        <div className="font-mono font-semibold text-[#F8FAFC]">{a.segment_code}</div>
                        <div className="text-[11px] text-slate-400">
                          {a.forecast_status === "stale_repair"
                            ? "Post-repair forecast stale — reinspection needed"
                            : "High severity awaiting inspector verification"}
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
