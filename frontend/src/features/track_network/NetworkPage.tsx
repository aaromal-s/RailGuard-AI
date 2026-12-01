import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, RotateCcw, SlidersHorizontal } from "lucide-react";
import { apiRequest, formatChainage, formatMm, formatUtcDate, type SegmentSummary } from "../../lib/api";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ChainageStrip } from "../../components/ChainageStrip";
import { EmptyState, ErrorState, LoadingState } from "../../components/DataState";
import { SeverityBadge } from "../../components/SeverityBadge";
import { ForecastStatusBadge, VerificationBadge } from "../../components/StatusBadge";

const GRADE_FILL: Record<string, string> = {
  High: "#dc2626",
  Moderate: "#f59e0b",
  Low: "#2563eb",
  Normal: "#64748b",
};

export function NetworkPage() {
  const { corridor, track, buildQueryString } = useWorkspaceFilters();
  const [searchParams, setSearchParams] = useSearchParams();
  const [severityFilter, setSeverityFilter] = useState(searchParams.get("severity") || "");
  const [minChainage, setMinChainage] = useState(searchParams.get("min_chainage") || "");
  const [maxChainage, setMaxChainage] = useState(searchParams.get("max_chainage") || "");
  const [inspectedAfter, setInspectedAfter] = useState(searchParams.get("inspected_after") || "");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [hoveredId, setHoveredId] = useState<number | null>(null);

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

  const segments = segmentsQuery.data || [];
  const activeId = hoveredId ?? selectedId;
  const activeSegment = segments.find((s) => s.id === activeId) || null;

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
    return coords;
  }, [segments]);

  const applyUrlFilters = (nextSev: string) => {
    setSeverityFilter(nextSev);
    const next = new URLSearchParams(searchParams);
    if (nextSev) next.set("severity", nextSev);
    else next.delete("severity");
    setSearchParams(next, { replace: true });
  };

  const resetFilters = () => {
    applyUrlFilters("");
    setMinChainage("");
    setMaxChainage("");
    setInspectedAfter("");
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Track Network &amp; Chainage Explorer
          </h1>
          <p className="mt-0.5 text-xs text-slate-600">
            Synchronized WGS84 alignment map, linear chainage twin, and segment inspection matrix.
          </p>
        </div>
        <button
          type="button"
          onClick={resetFilters}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset Filters</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <SlidersHorizontal className="h-3.5 w-3.5 text-blue-600" />
            <span>Corridor &amp; Inspection Filters</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {["", "High", "Moderate", "Low", "Normal"].map((g) => (
              <button
                key={g || "all"}
                type="button"
                onClick={() => applyUrlFilters(g)}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                  severityFilter === g
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                {g || "All Grades"}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-medium text-slate-700">
            Severity Grade
            <select
              value={severityFilter}
              onChange={(e) => applyUrlFilters(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
            >
              <option value="">All severities</option>
              <option value="High">High</option>
              <option value="Moderate">Moderate</option>
              <option value="Low">Low</option>
              <option value="Normal">Normal</option>
            </select>
          </label>
          <label className="text-xs font-medium text-slate-700">
            Min Chainage (m)
            <input
              type="number"
              value={minChainage}
              onChange={(e) => setMinChainage(e.target.value)}
              placeholder="0"
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Max Chainage (m)
            <input
              type="number"
              value={maxChainage}
              onChange={(e) => setMaxChainage(e.target.value)}
              placeholder="1200"
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Inspected On/After (UTC)
            <input
              type="date"
              value={inspectedAfter}
              onChange={(e) => setInspectedAfter(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
            />
          </label>
        </div>
      </div>

      {segmentsQuery.isLoading ? <LoadingState label="Loading track segments..." /> : null}
      {segmentsQuery.isError ? (
        <ErrorState message={(segmentsQuery.error as Error).message} onRetry={() => segmentsQuery.refetch()} />
      ) : null}

      {!segmentsQuery.isLoading && !segmentsQuery.isError && segments.length === 0 ? (
        <EmptyState
          title="No segments match the current filters"
          description="Widen the chainage, track, or severity filters."
        />
      ) : null}

      {segments.length > 0 ? (
        <>
          <div className="grid gap-4 lg:grid-cols-12">
            {/* Geographic Route Alignment Map */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-5">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Corridor Alignment Map</h2>
                <span className="font-mono text-[10px] text-slate-500">WGS84 · Dual Track</span>
              </div>
              {geoPoints ? (
                <svg
                  viewBox="0 0 600 205"
                  className="w-full rounded-lg border border-slate-800 bg-slate-950"
                >
                  {/* Subtle lat/lon grid */}
                  <g stroke="#1e293b" strokeWidth="1">
                    <line x1="0" y1="50" x2="600" y2="50" />
                    <line x1="0" y1="100" x2="600" y2="100" />
                    <line x1="0" y1="150" x2="600" y2="150" />
                    <line x1="150" y1="0" x2="150" y2="205" />
                    <line x1="300" y1="0" x2="300" y2="205" />
                    <line x1="450" y1="0" x2="450" y2="205" />
                  </g>
                  {geoPoints.map(({ seg, x1, y1, x2, y2 }) => {
                    const g = seg.latest.effective_grade || "Normal";
                    const isSel = seg.id === activeId;
                    return (
                      <g
                        key={seg.id}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredId(seg.id)}
                        onMouseLeave={() => setHoveredId(null)}
                        onClick={() => setSelectedId(seg.id)}
                      >
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={GRADE_FILL[g] || GRADE_FILL.Normal}
                          strokeWidth={isSel ? 11 : 7}
                          strokeLinecap="round"
                          opacity={isSel ? 1 : 0.85}
                        />
                        {isSel ? (
                          <circle
                            cx={(x1 + x2) / 2}
                            cy={(y1 + y2) / 2}
                            r={7}
                            fill="#ffffff"
                            stroke="#0f172a"
                            strokeWidth={2.5}
                          />
                        ) : null}
                      </g>
                    );
                  })}
                  <text x="16" y="192" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                    SW 0m
                  </text>
                  <text x="530" y="24" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                    NE 1200m
                  </text>
                </svg>
              ) : (
                <div className="rounded border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  No line geometry coordinates in source data; using linear chainage view.
                </div>
              )}

              {activeSegment ? (
                <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900">{activeSegment.segment_code}</span>
                    <SeverityBadge grade={activeSegment.latest.effective_grade} />
                  </div>
                  <div className="mt-1 text-slate-600 tabular-nums">
                    Chainage {formatChainage(activeSegment.start_chainage_m, activeSegment.end_chainage_m)} ·{" "}
                    {activeSegment.track_type} · Latest {formatMm(activeSegment.latest.observed_longitudinal_mm)}
                  </div>
                  <div className="mt-2">
                    <Link
                      to={`/app/segments/${activeSegment.id}${buildQueryString()}`}
                      className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <span>Open Segment Detail</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                  Hover or click any corridor track segment on the map or chainage strip to preview its telemetry.
                </div>
              )}
            </div>

            {/* Linear Chainage View */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-7">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Linear Chainage View (100 m Segments)</h2>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-700">
                  {segments.length} segments
                </span>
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

          {/* Segment Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Segment Code</th>
                  <th className="px-3 py-2.5">Track</th>
                  <th className="px-3 py-2.5">Chainage</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Severity</th>
                  <th className="px-3 py-2.5">Review</th>
                  <th className="px-3 py-2.5 text-right">Observed</th>
                  <th className="px-3 py-2.5 text-right">30d Forecast</th>
                  <th className="px-3 py-2.5">Freshness</th>
                  <th className="px-3 py-2.5">Last Inspected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {segments.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => setSelectedId(s.id)}
                    className={`cursor-pointer transition hover:bg-blue-50/40 ${
                      activeId === s.id ? "bg-blue-50/80" : ""
                    }`}
                  >
                    <td className="px-4 py-2.5 font-mono font-semibold text-blue-700">
                      <Link
                        to={`/app/segments/${s.id}${buildQueryString()}`}
                        onClick={(e) => e.stopPropagation()}
                        className="hover:underline"
                      >
                        {s.segment_code}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 font-medium">{s.track_code}</td>
                    <td className="px-3 py-2.5 tabular-nums">{formatChainage(s.start_chainage_m, s.end_chainage_m)}</td>
                    <td className="px-3 py-2.5">{s.track_type}</td>
                    <td className="px-3 py-2.5">
                      <SeverityBadge grade={s.latest.effective_grade} />
                    </td>
                    <td className="px-3 py-2.5">
                      <VerificationBadge status={s.latest.verification_status} />
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {formatMm(s.latest.observed_longitudinal_mm)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {formatMm(s.latest.forecast_longitudinal_mm)}
                    </td>
                    <td className="px-3 py-2.5">
                      <ForecastStatusBadge status={s.latest.forecast_status} />
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-600">
                      {formatUtcDate(s.latest.observed_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
