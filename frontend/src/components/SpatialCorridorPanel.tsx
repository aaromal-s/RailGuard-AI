import { useMemo, useState } from "react";
import { AlertOctagon, Camera, Clock, MapPin, ZoomIn, ZoomOut } from "lucide-react";
import { formatChainage, formatMm, type SegmentSummary } from "../lib/api";
import type { RecentVisionSummary } from "../lib/railguardService";
import { SeverityBadge } from "./SeverityBadge";

type FeedFilter = "all" | "critical" | "vision" | "stale";

const GRADE_STROKE: Record<string, string> = {
  High: "#dc2626",
  Moderate: "#d97706",
  Low: "#2563eb",
  Normal: "#16a34a",
};

interface ViolationItem {
  id: string;
  segmentId: number;
  segmentCode: string;
  chainage: string;
  category: "critical" | "vision" | "stale" | "warning";
  title: string;
  detail: string;
  severity: string;
}

export function SpatialCorridorPanel({
  segments,
  visionBySegment,
  selectedSegmentId,
  hoveredSegmentId,
  onSelectSegment,
  onHoverSegment,
}: {
  segments: SegmentSummary[];
  visionBySegment: Record<string, RecentVisionSummary>;
  selectedSegmentId?: number | null;
  hoveredSegmentId?: number | null;
  onSelectSegment: (segmentId: number) => void;
  onHoverSegment?: (segmentId: number | null) => void;
}) {
  const [feedFilter, setFeedFilter] = useState<FeedFilter>("all");
  const [mapZoom, setMapZoom] = useState<1 | 1.35>(1);

  const mapNodes = useMemo(() => {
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

    const hasRealGeo = Number.isFinite(minLon);
    const spanX = Math.max(1e-6, maxLon - minLon);
    const spanY = Math.max(1e-6, maxLat - minLat);

    return segments.map((s) => {
      const trackShift = s.track_code === "DOWN" ? 14 : -14;
      const c = s.geometry_geojson?.coordinates;
      if (hasRealGeo && c && c.length >= 2) {
        const x1 = 44 + ((c[0][0] - minLon) / spanX) * 552;
        const y1 = 195 - ((c[0][1] - minLat) / spanY) * 140 + trackShift;
        const x2 = 44 + ((c[1][0] - minLon) / spanX) * 552;
        const y2 = 195 - ((c[1][1] - minLat) / spanY) * 140 + trackShift;
        return { seg: s, x1, y1, x2, y2, hasRealGeo: true };
      }
      // Synthetic curved alignment projection across 0-1200 m
      const t1 = Math.min(1, Math.max(0, s.start_chainage_m / 1200));
      const t2 = Math.min(1, Math.max(0, s.end_chainage_m / 1200));
      const curve = (t: number) => 130 - Math.sin(t * Math.PI * 1.4) * 55;
      return {
        seg: s,
        x1: 44 + t1 * 552,
        y1: curve(t1) + trackShift,
        x2: 44 + t2 * 552,
        y2: curve(t2) + trackShift,
        hasRealGeo: false,
      };
    });
  }, [segments]);

  const violations: ViolationItem[] = useMemo(() => {
    const list: ViolationItem[] = [];
    for (const s of segments) {
      const grade = s.latest.effective_grade || "Normal";
      const vision = visionBySegment[s.segment_code];
      if (vision) {
        list.push({
          id: `vis-${s.id}`,
          segmentId: s.id,
          segmentCode: s.segment_code,
          chainage: formatChainage(s.start_chainage_m, s.end_chainage_m),
          category: "vision",
          title: `Vision AI: ${vision.detections_count} surface defect box(es)`,
          detail: `${vision.overall_condition} surface condition · ${vision.source || "Track frame"}`,
          severity: vision.overall_condition === "Critical" ? "High" : vision.overall_condition,
        });
      }
      if (grade === "High") {
        list.push({
          id: `crit-${s.id}`,
          segmentId: s.id,
          segmentCode: s.segment_code,
          chainage: formatChainage(s.start_chainage_m, s.end_chainage_m),
          category: "critical",
          title: `EN 13848 Critical Deviation (${formatMm(s.latest.observed_longitudinal_mm)})`,
          detail:
            s.latest.verification_status === "awaiting_review"
              ? "Awaiting inspector sign-off"
              : `Verified · ${s.open_work_order_count} open work order(s)`,
          severity: "High",
        });
      } else if (s.latest.forecast_status === "stale_repair") {
        list.push({
          id: `stale-${s.id}`,
          segmentId: s.id,
          segmentCode: s.segment_code,
          chainage: formatChainage(s.start_chainage_m, s.end_chainage_m),
          category: "stale",
          title: "Post-Repair Forecast Stale",
          detail: `Re-inspection needed to establish new deterioration baseline`,
          severity: grade,
        });
      }
    }
    return list;
  }, [segments, visionBySegment]);

  const visibleViolations = useMemo(() => {
    if (feedFilter === "all") return violations;
    return violations.filter((v) => v.category === feedFilter);
  }, [violations, feedFilter]);

  const critCount = violations.filter((v) => v.category === "critical").length;
  const visCount = violations.filter((v) => v.category === "vision").length;
  const staleCount = violations.filter((v) => v.category === "stale").length;

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left Interactive Spatial Corridor Map */}
      <div className="liquid-glass animate-fade-up rounded-2xl p-4 lg:col-span-7">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#F8FAFC]">
              <MapPin className="h-4 w-4 text-[#FACC15]" />
              <span>Corridor Spatial Route &amp; Defect Map</span>
            </h2>
            <p className="text-[11px] text-slate-400">
              Dual-track alignment pins colored by effective severity · click any pin to inspect
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMapZoom((z) => (z === 1 ? 1.35 : 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-800 bg-[#181412] px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:bg-stone-900/70"
            >
              {mapZoom === 1 ? <ZoomIn className="h-3.5 w-3.5" /> : <ZoomOut className="h-3.5 w-3.5" />}
              <span>{mapZoom === 1 ? "Zoom In" : "Fit Route"}</span>
            </button>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-stone-800 bg-[#0C0A09]">
          <svg
            viewBox="0 0 640 250"
            className="h-64 w-full transition-transform duration-300"
            style={{ transform: `scale(${mapZoom})`, transformOrigin: "center center" }}
          >
            {/* Subtle engineering topological grid */}
            <defs>
              <pattern id="rail-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                <path d="M 32 0 L 0 0 0 32" fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth="0.8" />
              </pattern>
            </defs>
            <rect width="640" height="250" fill="url(#rail-grid)" />

            {/* Segment polylines and pins */}
            {mapNodes.map(({ seg, x1, y1, x2, y2 }) => {
              const grade = seg.latest.effective_grade || "Normal";
              const color = GRADE_STROKE[grade] || GRADE_STROKE.Normal;
              const isSel = seg.id === selectedSegmentId;
              const isHov = seg.id === hoveredSegmentId;
              const cx = (x1 + x2) / 2;
              const cy = (y1 + y2) / 2;
              const hasVision = Boolean(visionBySegment[seg.segment_code]);
              return (
                <g
                  key={seg.id}
                  className="cursor-pointer"
                  onMouseEnter={() => onHoverSegment?.(seg.id)}
                  onMouseLeave={() => onHoverSegment?.(null)}
                  onClick={() => onSelectSegment(seg.id)}
                >
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={color}
                    strokeWidth={isSel || isHov ? 9.5 : 5.5}
                    strokeLinecap="round"
                    strokeOpacity={isSel || isHov ? 1 : 0.85}
                  />
                  {isSel || isHov ? (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={11.5}
                      fill="none"
                      stroke="#FACC15"
                      strokeWidth={2.5}
                    />
                  ) : null}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={grade === "High" ? 5 : 3.8}
                    fill={color}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                  {hasVision ? (
                    <circle cx={cx + 5} cy={cy - 6} r={3.5} fill="#1C1917" stroke="#FACC15" strokeWidth={1.2} />
                  ) : null}
                </g>
              );
            })}

            {/* Track direction & intermediate kilometre post markers */}
            <text x="42" y="22" fontSize="10" fill="#FACC15" fontFamily="monospace" fontWeight="bold">
              TRACK UP ▸
            </text>
            <text x="42" y="214" fontSize="10" fill="#94a3b8" fontFamily="monospace" fontWeight="bold">
              ◂ TRACK DOWN
            </text>
            <text x="38" y="236" fontSize="10" fill="#64748b" fontFamily="monospace">
              PK 0+000
            </text>
            <text x="218" y="236" fontSize="10" fill="#64748b" fontFamily="monospace">
              PK 0+400
            </text>
            <text x="398" y="236" fontSize="10" fill="#64748b" fontFamily="monospace">
              PK 0+800
            </text>
            <text x="548" y="236" fontSize="10" fill="#64748b" fontFamily="monospace">
              PK 1+200
            </text>
          </svg>

          {(() => {
            const hovSeg = segments.find((s) => s.id === (hoveredSegmentId ?? selectedSegmentId));
            if (!hovSeg) return null;
            return (
              <div className="liquid-glass-dark animate-fade-up pointer-events-none absolute right-3 top-2.5 flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-[11px] text-[#F8FAFC] shadow-xl">
                <span className="font-mono font-bold text-[#FACC15]">{hovSeg.segment_code}</span>
                <span className="tabular-nums text-slate-300">
                  {formatMm(hovSeg.latest.observed_longitudinal_mm)}
                </span>
                <SeverityBadge grade={hovSeg.latest.effective_grade} />
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-800 bg-stone-900/80 px-3 py-2 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-red-600" /> High
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Moderate
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Low
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Normal
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400">
              <span className="h-2 w-2 rounded-full bg-[#1C1917] ring-1 ring-[#FACC15]" /> Vision AI Scan Linked
            </span>
          </div>
        </div>
      </div>

      {/* Right Violations & Fault Feed (Hubble Style) */}
      <div className="liquid-glass animate-fade-up flex flex-col rounded-2xl p-4 lg:col-span-5">
        <div className="mb-2.5 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#F8FAFC]">Active Violations &amp; AI Alerts</h2>
            <p className="text-[11px] text-slate-400">Unified geometry violations, vision defects &amp; stale forecasts</p>
          </div>
          <span className="rounded-full bg-[#F97316] px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-white">
            {violations.length}
          </span>
        </div>

        <div className="mb-2.5 flex flex-wrap gap-1.5 text-[11px]">
          {[
            { key: "all" as const, label: `All (${violations.length})` },
            { key: "critical" as const, label: `Critical (${critCount})` },
            { key: "vision" as const, label: `Vision (${visCount})` },
            { key: "stale" as const, label: `Stale (${staleCount})` },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFeedFilter(tab.key)}
              className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                feedFilter === tab.key
                  ? "bg-[#F97316] text-white"
                  : "border border-stone-800 bg-[#181412] text-slate-400 hover:bg-stone-900/70"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="max-h-60 flex-1 space-y-1.5 overflow-y-auto pr-1">
          {visibleViolations.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-800 p-6 text-center text-xs text-slate-400">
              No active violations in this filter category.
            </div>
          ) : (
            visibleViolations.map((v) => {
              const Icon =
                v.category === "vision" ? Camera : v.category === "stale" ? Clock : AlertOctagon;
              const isSel = v.segmentId === selectedSegmentId || v.segmentId === hoveredSegmentId;
              return (
                <button
                  key={v.id}
                  type="button"
                  onMouseEnter={() => onHoverSegment?.(v.segmentId)}
                  onMouseLeave={() => onHoverSegment?.(null)}
                  onClick={() => onSelectSegment(v.segmentId)}
                  className={`flex w-full items-start justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                    isSel
                      ? "border-[#F97316] bg-orange-950/45 shadow-sm"
                      : "border-stone-800 bg-stone-900/80 hover:border-stone-700 hover:bg-stone-800/80"
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <Icon
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        v.category === "critical"
                          ? "text-red-600"
                          : v.category === "vision"
                            ? "text-[#FACC15]"
                            : "text-amber-600"
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[#F8FAFC]">{v.title}</div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
                        {v.segmentCode} · {v.chainage}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">{v.detail}</div>
                    </div>
                  </div>
                  <div className="shrink-0">
                    <SeverityBadge grade={v.severity} />
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
