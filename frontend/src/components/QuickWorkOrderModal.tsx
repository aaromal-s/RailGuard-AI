import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { CalendarClock, CheckCircle2, ShieldAlert, Wrench, X } from "lucide-react";
import { apiRequest, ApiError, formatChainage, formatMm, type SegmentSummary, type WorkOrder } from "../lib/api";
import { useAuth } from "../app/AuthContext";
import { computeCompositeRiskIndex, computeTsrAdvisory } from "../lib/trackEngineering";
import type { RecentVisionSummary } from "../lib/railguardService";

interface Props {
  segment: SegmentSummary;
  visionInfo?: RecentVisionSummary;
  queryString: string;
  onClose: () => void;
}

const PRESETS = [
  "Mechanized Tamping & Geometry Reset",
  "Fastener & Rail Clip Replacement",
  "Post-Intervention Geometry Verification",
];

export function QuickWorkOrderModal({ segment, visionInfo, queryString, onClose }: Props) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canPlan = user?.role === "planner" || user?.role === "admin";
  const tsr = computeTsrAdvisory(segment);
  const ctri = computeCompositeRiskIndex(segment, visionInfo);

  const defaultDue = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
  const [preset, setPreset] = useState(PRESETS[0]);
  const [title, setTitle] = useState(`${PRESETS[0]} — ${segment.segment_code}`);
  const [dueDate, setDueDate] = useState(defaultDue);
  const [description, setDescription] = useState(
    `Dispatched via Overview Cockpit. Severity: ${segment.latest.effective_grade || "Pending"}, Peak: ${formatMm(segment.latest.observed_longitudinal_mm)}, TSR: ${tsr.label}, CTRI: ${ctri.score}/100.`
  );
  const [createdWo, setCreatedWo] = useState<WorkOrder | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest<WorkOrder>("/work-orders", {
        method: "POST",
        body: JSON.stringify({
          segment_id: segment.id,
          title,
          description,
          due_date: dueDate ? `${dueDate}T12:00:00Z` : null,
        }),
      }),
    onSuccess: (wo) => {
      setErrorMsg(null);
      setCreatedWo(wo);
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["overview-wos"] });
      queryClient.invalidateQueries({ queryKey: ["maintenance-queue"] });
      queryClient.invalidateQueries({ queryKey: ["work-orders"] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : "Failed to dispatch work order");
    },
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C0A09]/75 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-label="Quick Work Order Dispatch"
        className="liquid-glass-dark animate-fade-up w-full max-w-lg rounded-2xl border border-stone-700 p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-stone-800 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-[#F97316]" />
              <h2 className="text-base font-bold text-[#F8FAFC]">Inline Work Order Dispatch</h2>
            </div>
            <p className="mt-0.5 font-mono text-xs text-[#FACC15]">
              {segment.segment_code} · {formatChainage(segment.start_chainage_m, segment.end_chainage_m)} · {tsr.label}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dispatch modal"
            className="rounded-lg border border-stone-800 bg-stone-900 p-1.5 text-slate-400 hover:text-[#F8FAFC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {createdWo ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/35 p-4 text-xs text-emerald-200">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                <span>Work Order #{createdWo.id} Dispatched</span>
              </div>
              <p className="mt-1 text-slate-300">{createdWo.title}</p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-xs font-semibold text-slate-200"
              >
                Return to Cockpit
              </button>
              <button
                type="button"
                onClick={() => navigate(`/app/maintenance/work-orders/${createdWo.id}${queryString}`)}
                className="rounded-lg bg-[#F97316] px-3 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
              >
                Open Work Order #{createdWo.id}
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="mt-4 space-y-3 text-xs"
          >
            {!canPlan ? (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/35 p-3 text-amber-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#FACC15]" />
                <div>
                  <div className="font-semibold">Planner or Admin Role Required</div>
                  <p className="mt-0.5 text-[11px] text-amber-300/90">
                    Signed in as <span className="font-mono uppercase">{user?.role}</span>. You can inspect this schedule or open the{" "}
                    <Link to={`/app/maintenance/queue${queryString}`} className="underline">
                      Priority Queue
                    </Link>
                    .
                  </p>
                </div>
              </div>
            ) : null}

            <div>
              <label className="mb-1 block font-semibold text-slate-300">Intervention Template</label>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setPreset(p);
                      setTitle(`${p} — ${segment.segment_code}`);
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      preset === p
                        ? "border-[#F97316] bg-orange-950/45 text-[#FACC15]"
                        : "border-stone-800 bg-[#14110F] text-slate-300 hover:border-stone-700"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-300">Work Order Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-stone-700 bg-[#14110F] px-3 py-2 text-xs text-[#F8FAFC] outline-none focus:border-[#F97316]"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 flex items-center gap-1 font-semibold text-slate-300">
                  <CalendarClock className="h-3.5 w-3.5 text-[#FACC15]" />
                  <span>Target Due Date</span>
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-lg border border-stone-700 bg-[#14110F] px-3 py-2 text-xs text-[#F8FAFC] outline-none focus:border-[#F97316]"
                />
              </div>
              <div className="rounded-lg border border-stone-800 bg-[#14110F] px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Composite Risk (CTRI)</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[#F97316]">
                  {ctri.score} / 100 ({ctri.tier})
                </div>
                <div className="text-[10px] text-slate-400">
                  Geom {ctri.geometryPts} + Vision {ctri.visionPts}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-300">Engineering Scope & Notes</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-stone-700 bg-[#14110F] px-3 py-2 text-xs text-[#F8FAFC] outline-none focus:border-[#F97316]"
              />
            </div>

            {errorMsg ? (
              <div className="rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-[11px] text-red-300">
                {errorMsg}
              </div>
            ) : null}

            <div className="flex justify-end gap-2 border-t border-stone-800 pt-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 font-semibold text-slate-300 hover:text-[#F8FAFC]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canPlan || createMutation.isPending}
                className="rounded-lg bg-[#F97316] px-4 py-2 font-semibold text-white hover:bg-[#EA580C] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {createMutation.isPending ? "Dispatching..." : "Dispatch Work Order"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
