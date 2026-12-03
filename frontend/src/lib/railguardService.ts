import { apiRequest, type Corridor, type MaintenanceQueueItem, type SegmentSummary } from "./api";

export interface ImageDefectBox {
  id: string;
  class_id?: number;
  category: string;
  confidence?: number;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  severity: "Normal" | "Warning" | "Critical";
}

export interface ImageDetectionResult {
  simulated: boolean;
  segment_code: string;
  inspected_at: string;
  source_image: string;
  model_version: string;
  model_name: string;
  overall_condition: "Normal" | "Warning" | "Critical";
  defects: ImageDefectBox[];
  ground_truth_boxes: ImageDefectBox[];
}

export interface VisionSampleItem {
  split: string;
  filename: string;
  image_url: string;
  ground_truth_count: number;
  classes: string[];
  ground_truth_boxes?: ImageDefectBox[];
}

export interface VisionDatasetMetricsResponse {
  version_tag: string | null;
  selected_model?: string;
  train_patches?: number;
  valid_patches?: number;
  test_patches?: number;
  test_accuracy?: number;
  test_macro_f1?: number;
  critical_severity_recall?: number;
  per_class_test?: Record<
    string,
    { name: string; severity: string; precision: number; recall: number; f1: number; support: number }
  >;
  dataset_report: {
    available: boolean;
    dataset_path?: string;
    image_resolution?: string;
    total_images?: number;
    total_boxes?: number;
    splits?: Record<
      string,
      {
        image_files: number;
        label_files: number;
        paired_samples: number;
        images_without_label: number;
        orphan_labels_without_image: number;
        empty_label_files: number;
        total_boxes: number;
      }
    >;
    class_distribution?: Array<{
      class_id: number;
      name: string;
      severity: string;
      train_boxes: number;
      valid_boxes: number;
      test_boxes: number;
      total_boxes: number;
    }>;
    data_quality_notes?: string[];
  };
}

export interface CorridorTimelineResponse {
  corridor_code: string;
  periods: string[];
  snapshots: Record<
    string,
    {
      summary: { normal: number; warning: number; high: number; median_mm: number };
      segments: Record<
        string,
        {
          effective_grade: string;
          observed_longitudinal_mm: number;
          verification_status: string;
          forecasted_change_mm: number | null;
        }
      >;
    }
  >;
}

export interface RecentVisionSummary {
  segment_code: string;
  overall_condition: "Normal" | "Warning" | "Critical";
  detections_count: number;
  source: string | null;
  inspected_at: string | null;
  run_at: string;
}

export interface UncertaintyAssessment {
  modelConfidence: number;
  engineeringCertainty: "High Certainty" | "Moderate Certainty" | "Low Certainty (Review Required)";
  uncertaintyWarnings: string[];
  sensorReliability: "Nominal" | "Degraded (Missing Channels)" | "Flagged (Extreme Value)";
}

export const railguardService = {
  listCorridors: () => apiRequest<Corridor[]>("/corridors"),

  listSegments: (qs = "") => apiRequest<SegmentSummary[]>(`/segments${qs}`),

  getMaintenanceQueue: (qs = "") => apiRequest<MaintenanceQueueItem[]>(`/maintenance/queue${qs}`),

  getVisionDatasetMetrics: () => apiRequest<VisionDatasetMetricsResponse>("/vision/dataset-metrics"),

  getCorridorTimeline: (corridorId: number, track?: string) =>
    apiRequest<CorridorTimelineResponse>(
      `/corridors/${corridorId}/timeline${track ? `?track=${encodeURIComponent(track)}` : ""}`
    ),

  getRecentVisionBySegment: () =>
    apiRequest<{ items: Record<string, RecentVisionSummary> }>("/vision/recent-by-segment"),

  listVisionSamples: () => apiRequest<{ available: boolean; samples: VisionSampleItem[] }>("/vision/samples"),

  detectImageDefects: (params: {
    segmentCode: string;
    inspectedAt: string;
    file?: File | null;
    sampleSplit?: string;
    sampleFilename?: string;
  }) => {
    const form = new FormData();
    form.append("segment_code", params.segmentCode);
    form.append("inspected_at", params.inspectedAt);
    if (params.sampleSplit && params.sampleFilename) {
      form.append("sample_split", params.sampleSplit);
      form.append("sample_filename", params.sampleFilename);
    } else if (params.file) {
      form.append("file", params.file);
    }
    return apiRequest<ImageDetectionResult>("/vision/detect", {
      method: "POST",
      body: form,
    });
  },

  deriveUncertainty(segment: SegmentSummary): UncertaintyAssessment {
    const probs = Object.values(segment.latest.class_probabilities || {});
    const maxProb = probs.length > 0 ? Math.max(...probs) : 0;
    const warnings: string[] = [];

    if (maxProb < 0.7) {
      warnings.push(`Class probability spread is wide (top class ${(maxProb * 100).toFixed(0)}%); human verification recommended.`);
    }
    if (segment.latest.forecast_status === "stale_repair") {
      warnings.push("Pre-repair forecast is stale following a geometry-changing intervention.");
    } else if (segment.latest.forecast_status === "unavailable_insufficient_history") {
      warnings.push("Maintenance history coverage has an unknown gap; 30-day forecast suppressed.");
    } else if (segment.latest.forecast_status === "unavailable_basis_mismatch") {
      warnings.push("Latest measurement basis differs from the corridor 25 m chord standard.");
    }
    if (segment.latest.quality_status === "flagged_review") {
      warnings.push("Plausible extreme geometry reading flagged for inspector sign-off.");
    }

    let sensorReliability: UncertaintyAssessment["sensorReliability"] = "Nominal";
    if (segment.latest.quality_status === "flagged_review") {
      sensorReliability = "Flagged (Extreme Value)";
    } else if (segment.latest.forecast_status === "unavailable_basis_mismatch") {
      sensorReliability = "Degraded (Missing Channels)";
    }

    let engineeringCertainty: UncertaintyAssessment["engineeringCertainty"] = "High Certainty";
    if (warnings.length >= 2 || segment.latest.forecast_status !== "fresh") {
      engineeringCertainty = "Low Certainty (Review Required)";
    } else if (warnings.length === 1 || segment.latest.verification_status !== "verified") {
      engineeringCertainty = "Moderate Certainty";
    }

    return {
      modelConfidence: maxProb,
      engineeringCertainty,
      uncertaintyWarnings: warnings,
      sensorReliability,
    };
  },

  computeAdaptiveBaseline(segment: SegmentSummary): {
    baselineMm: number;
    deviationFromBaselineMm: number;
    statusLabel: "Within Baseline" | "Elevated Drift" | "Exceeds Intervention Threshold";
  } {
    const baselineMm = segment.track_type === "Slab" ? 5.2 : 6.8;
    const current = segment.latest.observed_longitudinal_mm ?? baselineMm;
    const delta = current - baselineMm;
    let statusLabel: "Within Baseline" | "Elevated Drift" | "Exceeds Intervention Threshold" = "Within Baseline";
    if (current > 15.0) statusLabel = "Exceeds Intervention Threshold";
    else if (delta > 3.0) statusLabel = "Elevated Drift";
    return {
      baselineMm,
      deviationFromBaselineMm: delta,
      statusLabel,
    };
  },

  exportRowsToCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
    const escape = (val: string | number | null | undefined) => {
      const s = val === null || val === undefined ? "" : String(val);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [headers.join(","), ...rows.map((r) => r.map(escape).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },
};
