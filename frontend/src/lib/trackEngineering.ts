import type { SegmentSummary } from "./api";
import type { RecentVisionSummary } from "./railguardService";

export interface TsrAdvisory {
  restricted: boolean;
  maxSpeedKmh: number;
  lineSpeedKmh: number;
  label: string;
  reason: string;
  tone: "normal" | "warning" | "critical";
}

export interface CompositeRiskAssessment {
  score: number;
  geometryPts: number;
  visionPts: number;
  tier: "Critical" | "Elevated" | "Guarded" | "Low";
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function computeTqiScore(longMm: number | null | undefined): number {
  const v = Math.max(0, longMm ?? 6.8);
  return Number(Math.max(1.2, Math.min(9.9, 10 - v * 0.24)).toFixed(1));
}

export function formatPeriodShort(period: string): string {
  const parts = period.split("-");
  if (parts.length < 2) return period;
  const yearShort = parts[0].slice(-2);
  const monthIdx = Number(parts[1]) - 1;
  const mLabel = SHORT_MONTHS[monthIdx] || parts[1];
  return `${mLabel} '${yearShort}`;
}

export function computeTsrAdvisory(segment: SegmentSummary): TsrAdvisory {
  const longMm = Math.abs(segment.latest.observed_longitudinal_mm ?? 0);
  const twistMm = Math.abs(segment.latest.observed_twist_mm ?? longMm * 0.39);
  const crossMm = Math.abs(segment.latest.observed_cross_level_mm ?? longMm * 0.44);
  const grade = segment.latest.effective_grade;
  const lineSpeedKmh = segment.track_type === "Slab" ? 130 : 110;

  if (longMm > 20 || twistMm >= 8 || grade === "High") {
    const cap = longMm > 22 || twistMm >= 9.5 ? 40 : 60;
    return {
      restricted: true,
      maxSpeedKmh: cap,
      lineSpeedKmh,
      label: `TSR ${cap} km/h`,
      reason: `EN 13848 Immediate Action (${longMm.toFixed(1)} mm long. / ${twistMm.toFixed(1)} mm twist)`,
      tone: "critical",
    };
  }

  if (longMm > 10 || crossMm >= 6 || grade === "Moderate") {
    return {
      restricted: true,
      maxSpeedKmh: 80,
      lineSpeedKmh,
      label: "TSR 80 km/h",
      reason: `EN 13848 Alert Band (${longMm.toFixed(1)} mm peak deviation)`,
      tone: "warning",
    };
  }

  return {
    restricted: false,
    maxSpeedKmh: lineSpeedKmh,
    lineSpeedKmh,
    label: `${lineSpeedKmh} km/h Normal`,
    reason: "Within EN 13848 safe operating envelope",
    tone: "normal",
  };
}

export function computeCompositeRiskIndex(
  segment: SegmentSummary,
  visionInfo?: RecentVisionSummary
): CompositeRiskAssessment {
  const longMm = Math.abs(segment.latest.observed_longitudinal_mm ?? 6.8);
  const grade = segment.latest.effective_grade;
  const highProb = segment.latest.class_probabilities?.High ?? (grade === "High" ? 0.92 : grade === "Moderate" ? 0.42 : 0.08);

  // Geometry accounts for up to 65 points
  const geomSeverityBase = Math.min(1, longMm / 24) * 45 + highProb * 20;
  const geometryPts = Math.round(Math.min(65, geomSeverityBase));

  // Vision AI defect accounts for up to 35 points (with neutral baseline if no image scan linked yet)
  let visionPts = 8;
  if (visionInfo) {
    if (visionInfo.overall_condition === "Critical") {
      visionPts = Math.min(35, 26 + Math.min(9, visionInfo.detections_count * 2));
    } else if (visionInfo.overall_condition === "Warning") {
      visionPts = Math.min(24, 15 + Math.min(9, visionInfo.detections_count));
    } else {
      visionPts = 4;
    }
  } else if (grade === "High") {
    visionPts = 21;
  } else if (grade === "Moderate") {
    visionPts = 14;
  }

  const score = Math.min(100, geometryPts + visionPts);
  const tier: CompositeRiskAssessment["tier"] =
    score >= 75 ? "Critical" : score >= 50 ? "Elevated" : score >= 30 ? "Guarded" : "Low";

  return { score, geometryPts, visionPts, tier };
}
