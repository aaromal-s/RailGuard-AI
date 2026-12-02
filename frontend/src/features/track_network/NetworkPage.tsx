import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownUp, ArrowRight, CheckCircle2, Download, RotateCcw, Search } from "lucide-react";
import { apiRequest, formatChainage, formatMm, formatUtcDate, type SegmentSummary } from "../../lib/api";
import { railguardService } from "../../lib/railguardService";
import { useAuth } from "../../app/AuthContext";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ChainageStrip } from "../../components/ChainageStrip";
import { EmptyState, ErrorState, LoadingState } from "../../components/DataState";
import { SeverityBadge } from "../../components/SeverityBadge";
import { ForecastStatusBadge, VerificationBadge } from "../../components/StatusBadge";

const GRADE_FILL: Record<string, string> = {
  High: "#dc2626",
  Moderate: "#d97706",
  Low: "#f59e0b",
  Normal: "#16a34a",
};

type SortKey = "segment_code" | "observed_mm" | "change_mm" | "observed_at";

export function NetworkPage() {
  const { user } = useAuth();
  const { corridor, track, buildQueryString } = useWorkspaceFilters();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState("");
  const [severityFilter, setSeverityFilter] = useState(searchParams.get("severity") || "");
  const [minChainage, setMinChainage] = useState(searchParams.get("min_chainage") || "");
  const [maxChainage, setMaxChainage] = useState(searchParams.get("max_chainage") || "");
  const [inspectedAfter, setInspectedAfter] = useState(searchParams.get("inspected_after") || "");
  const [sortBy, setSortBy] = useState<SortKey>("segment_code");
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [checkedIds, setCheckedIds] = useState<number[]>([]);
  const [denseRows, setDenseRows] = useState(false);
  const [bulkStatusMsg, setBulkStatusMsg] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const apiQs = buildQueryString({
    severity: severityFilter || undefined,
    min_chainage_m: minChainage || undefined,
    max_chainage_m: maxChainage || undefined,
    inspected_after: inspectedAfter || undefined,
  });

  const segmentsQuery = useQuery({
    queryKey: ["segments", corridor, track, severityFilter, minChainage, maxChainage, inspectedAfter],
    queryFn: () => apiRequest<SegmentSummary[]>(`/segments${apiQs}`),
  });

  const rawSegments = segmentsQuery.data || [];

  const segments = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = q
      ? rawSegments.filter(
          (s) =>
            s.segment_code.toLowerCase().includes(q) ||
            s.track_code.toLowerCase().includes(q) ||
            s.track_type.toLowerCase().includes(q)
        )
      : rawSegments;

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortBy === "segment_code") {
        cmp = a.segment_code.localeCompare(b.segment_code);
      } else if (sortBy === "observed_mm") {
        cmp = (a.latest.observed_longitudinal_mm ?? -1) - (b.latest.observed_longitudinal_mm ?? -1);
      } else if (sortBy === "change_mm") {
        cmp = (a.latest.forecasted_change_mm ?? -999) - (b.latest.forecasted_change_mm ?? -999);
      } else if (sortBy === "observed_at") {
        cmp = (a.latest.observed_at || "").localeCompare(b.latest.observed_at || "");
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [rawSegments, searchTerm, sortBy, sortAsc]);

  const activeSegment = segments.find((s) => s.id === selectedId) || null;

  // Render map ONLY when actual coordinates exist in source geometry
  const geoPoints = useMemo(() => {
    const coords: Array<{ seg: SegmentSummary; x1: number; y1: number; x2: number; y2: number }> = [];
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;

    for (const s of segments) {
      const c = s.geometry_geojson?.coordinates;
      if (c && c.length >= 2) {
        minLon = Math.min(minLon, c[0][0], c[1][0]);
        maxLon = Math.max(maxLon, c[0][0], c[1][0]);
        minLat = Math.min(minLat, c[0][1], c[1][1]);
        maxLat = Math.max(maxLat, c[0][1], c[1][1]);
      }
    }
    if (!Number.isFinite(minLon)) return null;
    const spanX = Math.max(1e-6, maxLon - minLon);
    const spanY = Math.max(1e-6, maxLat - minLat);

    for (const s of segments) {
      const c = s.geometry_geojson?.coordinates;
      if (c && c.length >= 2) {
        const trackShift = s.track_code === "DOWN" ? 12 : -12;
        const x1 = 36 + ((c[0][0] - minLon) / spanX) * 528;
        const y1 = 165 - ((c[0][1] - minLat) / spanY) * 126 + trackShift;
        const x2 = 36 + ((c[1][0] - minLon) / spanX) * 528;
        const y2 = 165 - ((c[1][1] - minLat) / spanY) * 126 + trackShift;
        coords.push({ seg: s, x1, y1, x2, y2 });
      }
    }
    return coords.length > 0 ? coords : null;
  }, [segments]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) setSortAsc((v) => !v);
    else {
      setSortBy(key);
      setSortAsc(key === "segment_code");
    }
  };

  const applyUrlFilters = (nextSev: string) => {
    setSeverityFilter(nextSev);
    const next = new URLSearchParams(searchParams);
    if (nextSev) next.set("severity", nextSev);
    else next.delete("severity");
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100">
            Track Network &amp; Segments
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Searchable, filterable, and sortable segment inventory with coordinate map (when coordinates exist) and linear chainage schematic.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-700 bg-[#0D1424] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDenseRows(false)}
              className={`rounded-md px-2 py-1 font-medium ${!denseRows ? "bg-[#0D9488] text-white" : "text-slate-400"}`}
            >
              Comfortable
            </button>
            <button
              type="button"
              onClick={() => setDenseRows(true)}
              className={`rounded-md px-2 py-1 font-medium ${denseRows ? "bg-[#0D9488] text-white" : "text-slate-400"}`}
            >
              Compact
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setSearchTerm("");
              applyUrlFilters("");
              setMinChainage("");
              setMaxChainage("");
              setInspectedAfter("");
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0D1424] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-900/70"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Filters</span>
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-xs font-medium text-slate-300">
          Search Segment / Zone
          <div className="relative mt-1">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="CORR-01-UP..."
              className="w-full rounded-lg border border-slate-700 py-1.5 pl-8 pr-2.5 text-xs"
            />
          </div>
        </label>
        <label className="text-xs font-medium text-slate-300">
          Condition Severity
          <select
            value={severityFilter}
            onChange={(e) => applyUrlFilters(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1424] px-2.5 py-1.5 text-xs"
          >
            <option value="">All conditions</option>
            <option value="High">High (Critical)</option>
            <option value="Moderate">Moderate (Warning)</option>
            <option value="Low">Low (Warning)</option>
            <option value="Normal">Normal</option>
          </select>
        </label>
        <label className="text-xs font-medium text-slate-300">
          Min Chainage (m)
          <input
            type="number"
            value={minChainage}
            onChange={(e) => setMinChainage(e.target.value)}
            placeholder="0"
            className="mt-1 w-full rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs tabular-nums"
          />
        </label>
        <label className="text-xs font-medium text-slate-300">
          Max Chainage (m)
          <input
            type="number"
            value={maxChainage}
            onChange={(e) => setMaxChainage(e.target.value)}
            placeholder="1200"
            className="mt-1 w-full rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs tabular-nums"
          />
        </label>
        <label className="text-xs font-medium text-slate-300">
          Inspected On/After (UTC)
          <input
            type="date"
            value={inspectedAfter}
            onChange={(e) => setInspectedAfter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs tabular-nums"
          />
        </label>
      </div>

      {segmentsQuery.isLoading ? <LoadingState label="Loading track segments..." /> : null}
      {segmentsQuery.isError ? (
        <ErrorState message={(segmentsQuery.error as Error).message} onRetry={() => segmentsQuery.refetch()} />
      ) : null}

      {!segmentsQuery.isLoading && !segmentsQuery.isError && segments.length === 0 ? (
        <EmptyState
          title="No segments match the current filters"
          description="Adjust search terms or widen chainage and severity filters."
        />
      ) : null}

      {segments.length > 0 ? (
        <>
          <div className="grid gap-4 lg:grid-cols-12">
            {geoPoints ? (
              <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm lg:col-span-5">
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-100">Corridor Geographic Map</h2>
                  <span className="font-mono text-[10px] text-slate-400">WGS84 Source Coordinates</span>
                </div>
                <svg viewBox="0 0 600 205" className="w-full rounded-lg border border-slate-800 bg-[#0F172A]">
                  {geoPoints.map(({ seg, x1, y1, x2, y2 }) => {
                    const g = seg.latest.effective_grade || "Normal";
                    const isSel = seg.id === selectedId;
                    return (
                      <g
                        key={seg.id}
                        className="cursor-pointer"
                        onClick={() => setSelectedId(seg.id)}
                      >
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={GRADE_FILL[g] || GRADE_FILL.Normal}
                          strokeWidth={isSel ? 10 : 6}
                          strokeLinecap="round"
                        />
                        {isSel ? (
                          <circle cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} r={7} fill="#ffffff" stroke="#0F172A" strokeWidth={2.5} />
                        ) : null}
                      </g>
                    );
                  })}
                </svg>
                {activeSegment ? (
                  <div className="mt-3 flex items-center justify-between rounded-lg border border-sky-500/35 bg-sky-950/50 p-3 text-xs">
                    <div>
                      <div className="font-mono font-bold text-slate-100">{activeSegment.segment_code}</div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {formatChainage(activeSegment.start_chainage_m, activeSegment.end_chainage_m)} ·{" "}
                        {formatMm(activeSegment.latest.observed_longitudinal_mm)}
                      </div>
                    </div>
                    <Link
                      to={`/app/segments/${activeSegment.id}${buildQueryString()}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <span>Detail</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className={`rounded-xl border border-slate-800 bg-[#0D1424] p-4 shadow-sm ${geoPoints ? "lg:col-span-7" : "lg:col-span-12"}`}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-100">Linear Chainage View</h2>
                <span className="text-xs font-semibold tabular-nums text-slate-400">{segments.length} segments</span>
              </div>
              <ChainageStrip
                segments={segments.map((s) => ({
                  segment_id: s.id,
                  segment_code: s.segment_code,
                  track_code: s.track_code,
                  start_chainage_m: s.start_chainage_m,
                  end_chainage_m: s.end_chainage_m,
                  effective_grade: s.latest.effective_grade || "Normal",
                  verification_status: s.latest.verification_status,
                  observed_longitudinal_mm: s.latest.observed_longitudinal_mm,
                  forecast_status: s.latest.forecast_status,
                  forecasted_change_mm: s.latest.forecasted_change_mm,
                }))}
                selectedSegmentId={selectedId}
                onSelect={(id) => setSelectedId(id)}
              />
            </div>
          </div>

          {/* Multi-Select Bulk Action Bar */}
          {checkedIds.length > 0 || bulkStatusMsg ? (
            <div className="liquid-glass animate-fade-up flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-200">
                {checkedIds.length > 0 ? <span>{checkedIds.length} segment(s) selected</span> : null}
                {bulkStatusMsg ? (
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {bulkStatusMsg}
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {checkedIds.length > 0 && (user?.role === "inspector" || user?.role === "admin") ? (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={async () => {
                      const targets = segments.filter(
                        (s) =>
                          checkedIds.includes(s.id) &&
                          s.latest.inspection_id &&
                          s.latest.verification_status !== "verified"
                      );
                      if (targets.length === 0) {
                        setBulkStatusMsg("Selected segments are already verified.");
                        return;
                      }
                      setBulkBusy(true);
                      let ok = 0;
                      for (const seg of targets) {
                        try {
                          await apiRequest(`/inspections/${seg.latest.inspection_id}/reviews`, {
                            method: "POST",
                            body: JSON.stringify({
                              grade: seg.latest.predicted_grade || seg.latest.effective_grade || "Normal",
                              correction_reason: null,
                            }),
                          });
                          ok += 1;
                        } catch {
                          // continue remaining items
                        }
                      }
                      setBulkBusy(false);
                      setCheckedIds([]);
                      setBulkStatusMsg(`Verified ${ok} segment grade(s).`);
                      queryClient.invalidateQueries({ queryKey: ["segments"] });
                      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
                    }}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {bulkBusy ? "Verifying..." : "Bulk Confirm Predicted Grade"}
                  </button>
                ) : null}
                {checkedIds.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = segments.filter((s) => checkedIds.includes(s.id));
                      railguardService.exportRowsToCsv(
                        "railguard_selected_segments.csv",
                        ["Segment", "Corridor", "Track", "Severity", "Observed (mm)", "30d Delta (mm)", "Status"],
                        chosen.map((s) => [
                          s.segment_code,
                          s.corridor_code,
                          s.track_code,
                          s.latest.effective_grade,
                          s.latest.observed_longitudinal_mm,
                          s.latest.forecasted_change_mm,
                          s.latest.verification_status,
                        ])
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0D1424] px-3 py-1.5 font-semibold text-slate-300 hover:bg-slate-900/70"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export Selected</span>
                  </button>
                ) : null}
                {checkedIds.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setCheckedIds([])}
                    className="text-slate-400 hover:text-slate-100"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Sortable Track Segment Table */}
          <div className="max-h-[560px] overflow-auto rounded-2xl border border-slate-800 bg-[#0D1424] shadow-sm">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-800 bg-[#070B14] text-[11px] font-semibold uppercase tracking-wider text-slate-400 shadow-sm">
                <tr>
                  <th className="w-8 px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Select all segments"
                      checked={segments.length > 0 && checkedIds.length === segments.length}
                      onChange={(e) =>
                        setCheckedIds(e.target.checked ? segments.map((s) => s.id) : [])
                      }
                      className="rounded border-slate-700 text-[#14B8A6]"
                    />
                  </th>
                  <th className="px-4 py-2.5">
                    <button type="button" onClick={() => toggleSort("segment_code")} className="inline-flex items-center gap-1 hover:text-slate-100">
                      <span>Segment ID</span>
                      <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5">Zone / Track</th>
                  <th className="px-3 py-2.5">Location</th>
                  <th className="px-3 py-2.5">Latest Condition</th>
                  <th className="px-3 py-2.5">Review Status</th>
                  <th className="px-3 py-2.5 text-right">
                    <button type="button" onClick={() => toggleSort("observed_mm")} className="inline-flex items-center gap-1 hover:text-slate-100">
                      <span>Observed</span>
                      <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-right">
                    <button type="button" onClick={() => toggleSort("change_mm")} className="inline-flex items-center gap-1 hover:text-slate-100">
                      <span>Deterioration Trend</span>
                      <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5">
                    <button type="button" onClick={() => toggleSort("observed_at")} className="inline-flex items-center gap-1 hover:text-slate-100">
                      <span>Last Inspection</span>
                      <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {segments.map((s) => {
                  const padY = denseRows ? "py-1.5" : "py-2.5";
                  const isChecked = checkedIds.includes(s.id);
                  return (
                  <tr
                    key={s.id}
                    onClick={() => setSelectedId(s.id)}
                    className={`cursor-pointer transition hover:bg-slate-900/70 ${
                      selectedId === s.id ? "bg-sky-950/50" : ""
                    }`}
                  >
                    <td className={`px-3 ${padY}`} onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${s.segment_code}`}
                        checked={isChecked}
                        onChange={(e) =>
                          setCheckedIds((prev) =>
                            e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                          )
                        }
                        className="rounded border-slate-700 text-[#14B8A6]"
                      />
                    </td>
                    <td className={`px-4 ${padY} font-mono font-semibold text-[#14B8A6]`}>
                      <Link
                        to={`/app/segments/${s.id}${buildQueryString()}`}
                        onClick={(e) => e.stopPropagation()}
                        className="hover:underline"
                      >
                        {s.segment_code}
                      </Link>
                    </td>
                    <td className={`px-3 ${padY}`}>
                      {s.corridor_code} / Track {s.track_code}
                    </td>
                    <td className={`px-3 ${padY} tabular-nums text-slate-400`}>
                      {formatChainage(s.start_chainage_m, s.end_chainage_m)} ({s.track_type})
                    </td>
                    <td className={`px-3 ${padY}`}>
                      <SeverityBadge grade={s.latest.effective_grade} />
                    </td>
                    <td className={`px-3 ${padY}`}>
                      <VerificationBadge status={s.latest.verification_status} />
                    </td>
                    <td className={`px-3 ${padY} text-right font-semibold tabular-nums`}>
                      {formatMm(s.latest.observed_longitudinal_mm)}
                    </td>
                    <td className={`px-3 ${padY} text-right`}>
                      <div className="flex items-center justify-end gap-2">
                        <span className="font-semibold tabular-nums">
                          {formatMm(s.latest.forecasted_change_mm, true)}
                        </span>
                        <ForecastStatusBadge status={s.latest.forecast_status} />
                      </div>
                    </td>
                    <td className={`px-3 ${padY} tabular-nums text-slate-400`}>
                      {formatUtcDate(s.latest.observed_at)}
                    </td>
                    <td className={`px-3 ${padY}`}>
                      <Link
                        to={`/app/segments/${s.id}${buildQueryString()}`}
                        onClick={(e) => e.stopPropagation()}
                        className="text-xs font-semibold text-[#14B8A6] hover:underline"
                      >
                        Inspect →
                      </Link>
                    </td>
                  </tr>
                );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
