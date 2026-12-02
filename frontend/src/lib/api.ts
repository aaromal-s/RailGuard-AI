export type UserRole = "inspector" | "planner" | "admin";
export type SeverityGrade = "Normal" | "Low" | "Moderate" | "High";

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface SessionInfo {
  user: User;
  csrf_token: string;
  demo_mode: boolean;
}

export interface Corridor {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  default_segment_length_m: number;
  default_horizon_days: number;
  tracks: string[];
}

export interface ShapDriver {
  feature: string;
  label: string;
  value: string | number;
  contribution: number;
  direction: "increases_risk" | "decreases_risk";
}

export interface ShapExplanation {
  status: "available" | "unavailable";
  reason?: string;
  output_type?: string | null;
  target_class?: string;
  estimator?: string;
  background_sample_size?: number;
  drivers: ShapDriver[];
}

export interface LatestAssessmentSummary {
  assessment_id: number | null;
  inspection_id: number | null;
  observed_at: string | null;
  available_at: string | null;
  measurement_basis: string | null;
  segment_length_m: number | null;
  quality_status: string | null;
  predicted_grade: SeverityGrade | null;
  verified_grade: SeverityGrade | null;
  effective_grade: SeverityGrade | null;
  verification_status: "unassessed" | "awaiting_review" | "verified";
  observed_longitudinal_mm: number | null;
  observed_gauge_mm?: number | null;
  observed_alignment_mm?: number | null;
  observed_cross_level_mm?: number | null;
  observed_twist_mm?: number | null;
  forecast_longitudinal_mm: number | null;
  forecasted_change_mm: number | null;
  horizon_days: number | null;
  forecast_target_date: string | null;
  forecast_status: string | null;
  forecast_status_reason: string | null;
  priority_reason: string | null;
  priority_policy_version: string | null;
  model_version_tag: string | null;
  class_probabilities: Record<string, number>;
  shap_explanation: ShapExplanation | Record<string, never>;
}

export interface SegmentSummary {
  id: number;
  corridor_id: number;
  corridor_code: string;
  track_code: string;
  segment_code: string;
  start_chainage_m: number;
  end_chainage_m: number;
  length_m: number;
  track_type: string;
  traffic_exposure_value: number | null;
  traffic_exposure_unit: string | null;
  traffic_exposure_period: string | null;
  geometry_geojson: { type: string; coordinates: number[][] } | null;
  latest: LatestAssessmentSummary;
  open_work_order_count: number;
}

export interface MaintenanceQueueItem {
  segment_id: number;
  segment_code: string;
  corridor_code: string;
  track_code: string;
  start_chainage_m: number;
  end_chainage_m: number;
  track_type: string;
  traffic_exposure_value: number | null;
  traffic_exposure_unit: string | null;
  assessment_id: number | null;
  inspection_id: number | null;
  observed_at: string | null;
  predicted_grade: SeverityGrade | null;
  verified_grade: SeverityGrade | null;
  effective_grade: SeverityGrade | null;
  verification_status: string;
  observed_longitudinal_mm: number | null;
  observed_gauge_mm?: number | null;
  observed_alignment_mm?: number | null;
  observed_cross_level_mm?: number | null;
  observed_twist_mm?: number | null;
  forecast_longitudinal_mm: number | null;
  forecasted_change_mm: number | null;
  horizon_days: number | null;
  forecast_target_date: string | null;
  forecast_status: string | null;
  forecast_status_reason: string | null;
  priority_policy_version: string | null;
  priority_reason: string | null;
  open_work_order_id: number | null;
  open_work_order_status: string | null;
}

export interface WorkOrderEvent {
  id: number;
  actor_id: number;
  actor_name: string;
  from_status: string | null;
  to_status: string;
  note: string | null;
  created_at: string;
}

export interface WorkOrder {
  id: number;
  segment_id: number;
  segment_code: string;
  corridor_code: string;
  track_code: string;
  assessment_id: number | null;
  policy_version: string;
  title: string;
  description: string | null;
  status: "Open" | "Assigned" | "In Progress" | "Closed";
  priority_grade_snapshot: string;
  priority_reason_snapshot: string;
  requested_by_id: number;
  requested_by_name: string;
  assigned_to_id: number | null;
  assigned_to_name: string | null;
  due_date: string | null;
  closed_at: string | null;
  completion_notes: string | null;
  geometry_changed: boolean | null;
  created_at: string;
  updated_at: string;
  events: WorkOrderEvent[];
}

export interface ImportValidationIssue {
  row_number: number;
  field: string;
  severity: "error" | "warning" | "duplicate";
  reason: string;
  source_record_id?: string | null;
}

export interface InspectionImport {
  id: number;
  filename: string;
  status: "staged" | "committed" | "failed";
  total_rows: number;
  accepted_rows: number;
  duplicate_rows: number;
  warning_rows: number;
  error_rows: number;
  created_at: string;
  committed_at: string | null;
  uploaded_by_name: string | null;
  issues: ImportValidationIssue[];
  preview_rows: Array<{
    row_number: number;
    source_record_id: string;
    segment_code: string;
    status: string;
    longitudinal_level_abs_max_mm: string | number;
  }>;
  scoring_progress: Record<string, number>;
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp("(^| )" + name + "=([^;]+)"));
  return match ? decodeURIComponent(match[2]) : null;
}

let inMemoryCsrf: string | null = null;
export function setCsrfToken(token: string | null) {
  inMemoryCsrf = token;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrf = inMemoryCsrf || getCookie("rail_csrf");
    if (csrf) {
      headers.set("X-CSRF-Token", csrf);
    }
  }

  const res = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
    credentials: "include",
  });

  if (!res.ok) {
    let message = res.statusText || "Request failed";
    let code = `HTTP_${res.status}`;
    try {
      const data = await res.json();
      if (data?.error?.message) {
        message = data.error.message;
        code = data.error.code || code;
      } else if (data?.detail) {
        message = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(res.status, code, message);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export function formatUtcDate(iso: string | null | undefined, includeTime = false): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  if (!includeTime) return `${yyyy}-${mm}-${dd} UTC`;
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const min = String(d.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}

export function formatMm(val: number | null | undefined, signed = false): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const prefix = signed && val > 0 ? "+" : "";
  return `${prefix}${val.toFixed(2)} mm`;
}

export function formatChainage(startM: number, endM: number): string {
  return `${startM.toFixed(0)}–${endM.toFixed(0)} m`;
}
