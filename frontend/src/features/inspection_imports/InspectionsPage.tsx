import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Download, FileSpreadsheet, FileUp, Sparkles, ZoomIn } from "lucide-react";
import { apiRequest, ApiError, formatUtcDate, type InspectionImport, type SegmentSummary } from "../../lib/api";
import {
  railguardService,
  type ImageDetectionResult,
  type VisionSampleItem,
} from "../../lib/railguardService";
import { useAuth } from "../../app/AuthContext";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ErrorState, LoadingState } from "../../components/DataState";
import { SeverityBadge } from "../../components/SeverityBadge";
import { UploadZone } from "../../components/UploadZone";

interface ImportsListResponse {
  items: InspectionImport[];
  total: number;
  page: number;
  page_size: number;
}

interface ParsedCsvSummary {
  headers: string[];
  previewRows: Array<Record<string, string>>;
  rowCount: number;
  missingCounts: Record<string, number>;
  labelCounts: Record<string, number>;
}

function parseCsvClientPreview(text: string): ParsedCsvSummary {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { headers: [], previewRows: [], rowCount: 0, missingCounts: {}, labelCounts: {} };
  }
  const headers = lines[0].split(",").map((h) => h.trim());
  const missingCounts: Record<string, number> = Object.fromEntries(headers.map((h) => [h, 0]));
  const labelCounts: Record<string, number> = {};
  const previewRows: Array<Record<string, string>> = [];

  for (let i = 1; i < lines.length; i++) {
    const vals = lines[i].split(",");
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      const v = (vals[idx] ?? "").trim();
      row[h] = v;
      if (!v) missingCounts[h] = (missingCounts[h] || 0) + 1;
    });
    const lbl = row.source_label || "Unlabeled";
    labelCounts[lbl] = (labelCounts[lbl] || 0) + 1;
    if (previewRows.length < 5) previewRows.push(row);
  }

  return {
    headers,
    previewRows,
    rowCount: Math.max(0, lines.length - 1),
    missingCounts,
    labelCounts,
  };
}

const CANONICAL_COLUMNS = [
  "source_system",
  "source_record_id",
  "segment_code",
  "inspected_at",
  "measurement_basis",
  "longitudinal_level_abs_max_mm",
  "gauge_deviation_mm",
  "alignment_deviation_mm",
  "cross_level_mm",
  "twist_mm",
];

export function InspectionsPage() {
  const { user } = useAuth();
  const { buildQueryString } = useWorkspaceFilters();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<"csv" | "image">(
    searchParams.get("tab") === "image" ? "image" : "csv"
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [csvPreview, setCsvPreview] = useState<ParsedCsvSummary | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Image Inspection state (connected to trained YOLOv8 dataset classifier)
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [selectedSample, setSelectedSample] = useState<VisionSampleItem | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imgSegmentCode, setImgSegmentCode] = useState(
    searchParams.get("segment") || "CORR-01-UP-0300"
  );
  const [imgDate, setImgDate] = useState("2026-12-01");
  const [imgRunning, setImgRunning] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);
  const [imgResult, setImgResult] = useState<ImageDetectionResult | null>(null);
  const [showGroundTruth, setShowGroundTruth] = useState(true);
  const [confThreshold, setConfThreshold] = useState(0.35);
  const [hoveredBoxId, setHoveredBoxId] = useState<string | null>(null);
  const [zoomLevel, setZoomLevel] = useState<1 | 1.75 | 2.5>(1);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });

  const importsQuery = useQuery({
    queryKey: ["inspection-imports"],
    queryFn: () => apiRequest<ImportsListResponse>("/inspection-imports?page=1&page_size=25"),
  });

  const segmentsQuery = useQuery({
    queryKey: ["inspections-segments"],
    queryFn: () => apiRequest<SegmentSummary[]>("/segments"),
  });

  const samplesQuery = useQuery({
    queryKey: ["vision-samples"],
    queryFn: () => railguardService.listVisionSamples(),
    enabled: activeTab === "image",
  });

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return apiRequest<InspectionImport>("/inspection-imports", {
        method: "POST",
        body: form,
      });
    },
    onSuccess: (imp) => {
      setUploadError(null);
      setSelectedFile(null);
      setCsvPreview(null);
      queryClient.invalidateQueries({ queryKey: ["inspection-imports"] });
      navigate(`/app/inspections/${imp.id}${buildQueryString()}`);
    },
    onError: (err) => {
      setUploadError(err instanceof ApiError ? err.message : "Upload failed");
    },
  });

  const canUpload = user?.role === "inspector" || user?.role === "admin";

  const handleCsvPicked = async (file: File) => {
    setSelectedFile(file);
    setUploadError(null);
    try {
      const text = await file.text();
      setCsvPreview(parseCsvClientPreview(text));
    } catch {
      setCsvPreview(null);
    }
  };

  useEffect(() => {
    return () => {
      if (imagePreviewUrl && imagePreviewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  const handleImagePicked = (file: File) => {
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (file.size === 0) {
      setImgError("Selected image file is empty (0 bytes).");
      return;
    }
    if (["heic", "heif", "svg"].includes(ext)) {
      setImgError(`Unsupported image format (.${ext}). Please upload a JPG, PNG, or WEBP image.`);
      return;
    }
    setImageFile(file);
    setSelectedSample(null);
    setImgResult(null);
    setImgError(null);
    setImagePreviewUrl(URL.createObjectURL(file));
  };

  const handleSamplePicked = (sample: VisionSampleItem) => {
    setSelectedSample(sample);
    setImageFile(null);
    setImgResult(null);
    setImgError(null);
    setImagePreviewUrl(sample.image_url);
  };

  const handleRunImageDetection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imageFile && !selectedSample) return;
    setImgRunning(true);
    setImgError(null);
    try {
      const res = await railguardService.detectImageDefects({
        segmentCode: imgSegmentCode,
        inspectedAt: imgDate,
        file: imageFile,
        sampleSplit: selectedSample?.split,
        sampleFilename: selectedSample?.filename,
      });
      setImgResult(res);
      queryClient.invalidateQueries({ queryKey: ["vision-recent-by-segment"] });
    } catch (err) {
      setImgError(err instanceof ApiError ? err.message : "Image defect detection failed");
    } finally {
      setImgRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#F8FAFC]">Inspections Ingestion</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Ingest track-geometry CSV datasets or run trained multi-class visual defect detection on railway track imagery.
          </p>
        </div>
        <a
          href="/api/v1/inspection-imports/template"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-200 shadow-sm hover:bg-slate-900/70"
        >
          <Download className="h-3.5 w-3.5 text-[#FACC15]" />
          <span>Download CSV Template</span>
        </a>
      </div>

      {/* Mode Tabs */}
      <div className="inline-flex liquid-glass animate-fade-up rounded-2xl p-1 text-xs shadow-sm">
        <button
          type="button"
          onClick={() => setActiveTab("csv")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold transition ${
            activeTab === "csv" ? "bg-[#0284C7] text-white" : "text-slate-400 hover:text-[#F8FAFC]"
          }`}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          <span>CSV Inspection</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("image")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold transition ${
            activeTab === "image" ? "bg-[#0284C7] text-white" : "text-slate-400 hover:text-[#F8FAFC]"
          }`}
        >
          <Camera className="h-3.5 w-3.5" />
          <span>Image Inspection</span>
        </button>
      </div>

      {activeTab === "csv" ? (
        <>
          <div className="liquid-glass animate-fade-up rounded-2xl p-5 shadow-sm">
            <h2 className="text-sm font-bold text-[#F8FAFC]">Stage New Inspection CSV</h2>
            {!canUpload ? (
              <p className="mt-2 text-xs text-slate-400">
                Only authorized Inspectors or Administrators can upload inspection CSV files.
              </p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (selectedFile) uploadMutation.mutate(selectedFile);
                }}
                className="mt-3 space-y-4"
              >
                <UploadZone
                  accept=".csv,text/csv"
                  label="Drag & drop a track-geometry CSV here, or click to browse"
                  hint="Validates against canonical EN 13848 contract (segment_code, inspected_at, longitudinal_level_abs_max_mm)"
                  inputAriaLabel="Inspection CSV file"
                  onFileSelect={handleCsvPicked}
                />

                {csvPreview && selectedFile ? (
                  <div className="space-y-4 rounded-xl border border-slate-800 bg-[#080D16] p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#F8FAFC]">
                        Dataset Preview: {selectedFile.name} ({csvPreview.rowCount} rows)
                      </span>
                      <span className="text-slate-400">
                        Matched {CANONICAL_COLUMNS.filter((c) => csvPreview.headers.includes(c)).length}/
                        {CANONICAL_COLUMNS.length} canonical columns
                      </span>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-3">
                        <div className="font-semibold text-slate-200">Column Mapping &amp; Missingness</div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {CANONICAL_COLUMNS.map((col) => {
                            const present = csvPreview.headers.includes(col);
                            const miss = csvPreview.missingCounts[col] || 0;
                            return (
                              <span
                                key={col}
                                className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                                  present
                                    ? "border-emerald-500/35 bg-emerald-950/45 text-emerald-300"
                                    : "border-red-500/35 bg-red-950/50 text-red-400"
                                }`}
                              >
                                {col} {present ? `(miss: ${miss})` : "(missing col)"}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-3">
                        <div className="font-semibold text-slate-200">Source Label Distribution</div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {Object.entries(csvPreview.labelCounts).map(([lbl, cnt]) => (
                            <span
                              key={lbl}
                              className="rounded-full border border-slate-800 bg-slate-900/70 px-2.5 py-0.5 text-[11px] font-medium"
                            >
                              {lbl}: <strong>{cnt}</strong>
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    {csvPreview.previewRows.length > 0 ? (
                      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0F172A]">
                        <table className="w-full text-left text-[11px]">
                          <thead className="border-b border-slate-800 bg-slate-900/70">
                            <tr>
                              {csvPreview.headers.slice(0, 7).map((h) => (
                                <th key={h} className="px-2.5 py-1.5 font-mono font-semibold text-slate-400">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/80">
                            {csvPreview.previewRows.map((r, i) => (
                              <tr key={i}>
                                {csvPreview.headers.slice(0, 7).map((h) => (
                                  <td key={h} className="px-2.5 py-1.5 tabular-nums text-slate-300">
                                    {r[h] || "—"}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={!selectedFile || uploadMutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0369A1] disabled:opacity-50"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    <span>{uploadMutation.isPending ? "Validating..." : "Upload & Stage Preview"}</span>
                  </button>
                </div>
              </form>
            )}
            {uploadError ? (
              <div className="mt-3 rounded-lg border border-red-500/35 bg-red-950/50 px-3 py-2 text-xs text-red-300">
                {uploadError}
              </div>
            ) : null}
          </div>

          {importsQuery.isLoading ? <LoadingState label="Loading import batches..." /> : null}
          {importsQuery.isError ? (
            <ErrorState message={(importsQuery.error as Error).message} onRetry={() => importsQuery.refetch()} />
          ) : null}
          {importsQuery.data ? (
            <div className="overflow-x-auto liquid-glass animate-fade-up rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-[#080D16] text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Batch</th>
                    <th className="px-3 py-2.5">Filename</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Accepted</th>
                    <th className="px-3 py-2.5 text-right">Duplicates</th>
                    <th className="px-3 py-2.5 text-right">Warnings</th>
                    <th className="px-3 py-2.5 text-right">Errors</th>
                    <th className="px-3 py-2.5">Uploaded By</th>
                    <th className="px-3 py-2.5">Created (UTC)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {importsQuery.data.items.map((imp) => (
                    <tr key={imp.id} className="hover:bg-slate-900/70">
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#FACC15]">
                        <Link to={`/app/inspections/${imp.id}${buildQueryString()}`} className="hover:underline">
                          #{imp.id}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 font-medium text-[#F8FAFC]">{imp.filename}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            imp.status === "committed"
                              ? "border-emerald-500/35 bg-emerald-950/45 text-emerald-300"
                              : "border-amber-500/35 bg-amber-950/45 text-amber-300"
                          }`}
                        >
                          {imp.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{imp.accepted_rows}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{imp.duplicate_rows}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{imp.warning_rows}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-red-400">
                        {imp.error_rows}
                      </td>
                      <td className="px-3 py-2.5 text-slate-400">{imp.uploaded_by_name || "—"}</td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-400">
                        {formatUtcDate(imp.created_at, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : (
        /* Image Inspection Tab connected to trained vision-v1.0.0 classifier */
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="liquid-glass animate-fade-up rounded-2xl p-5 lg:col-span-6">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#F8FAFC]">Visual Track Defect Inspection</h2>
                <span className="rounded-full border border-emerald-500/35 bg-emerald-950/45 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                  Trained Vision Model (vision-v1.0.0)
                </span>
              </div>

              {!canUpload ? (
                <p className="text-xs text-slate-400">
                  Running defect detection requires an authorized Inspector or Administrator account.
                </p>
              ) : (
                <form onSubmit={handleRunImageDetection} className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-medium text-slate-300">
                      Segment ID
                      <select
                        value={imgSegmentCode}
                        onChange={(e) => setImgSegmentCode(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-2.5 py-1.5 text-xs"
                      >
                        {(segmentsQuery.data || []).map((s) => (
                          <option key={s.id} value={s.segment_code}>
                            {s.segment_code}
                          </option>
                        ))}
                        {!(segmentsQuery.data || []).length ? (
                          <option value="CORR-01-UP-0300">CORR-01-UP-0300</option>
                        ) : null}
                      </select>
                    </label>
                    <label className="text-xs font-medium text-slate-300">
                      Inspection Date
                      <input
                        type="date"
                        value={imgDate}
                        onChange={(e) => setImgDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs"
                      />
                    </label>
                  </div>

                  <UploadZone
                    accept=".jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.jfif,image/jpeg,image/png,image/webp"
                    label="Drop a track-bed or railhead image, or click to select"
                    hint="Supports JPG, PNG, or WEBP railway inspection imagery (any aspect ratio)"
                    inputAriaLabel="Track inspection image"
                    onFileSelect={handleImagePicked}
                  />

                  {samplesQuery.data?.available && samplesQuery.data.samples.length > 0 ? (
                    <div>
                      <div className="mb-1.5 text-xs font-semibold text-slate-300">
                        Or load a sample from the provided YOLOv8 dataset:
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {samplesQuery.data.samples.slice(0, 8).map((s) => {
                          const isSel = selectedSample?.filename === s.filename;
                          return (
                            <button
                              key={s.filename}
                              type="button"
                              onClick={() => handleSamplePicked(s)}
                              className={`overflow-hidden rounded-lg border text-left transition ${
                                isSel ? "border-[#0EA5E9] ring-2 ring-[#F97316]/30" : "border-slate-800 hover:border-slate-700"
                              }`}
                            >
                              <img src={s.image_url} alt={s.filename} className="h-14 w-full object-cover" />
                              <div className="p-1.5">
                                <div className="truncate text-[10px] font-semibold text-slate-200">
                                  {s.classes[0]}
                                </div>
                                <div className="text-[9px] text-slate-400">
                                  {s.split} · {s.ground_truth_count} GT box(es)
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {imgError ? (
                    <div className="rounded-lg border border-red-500/35 bg-red-950/50 px-3 py-2 text-xs text-red-300">
                      {imgError}
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    disabled={(!imageFile && !selectedSample) || imgRunning}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0369A1] disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{imgRunning ? "Running Detection..." : "Run Detection"}</span>
                  </button>
                </form>
              )}
            </div>

            <div className="liquid-glass animate-fade-up rounded-2xl p-5 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#F8FAFC]">Detection Results &amp; Bounding Boxes</h2>
                {imgResult?.ground_truth_boxes?.length ? (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-400">
                    <input
                      type="checkbox"
                      checked={showGroundTruth}
                      onChange={(e) => setShowGroundTruth(e.target.checked)}
                      className="rounded border-slate-700 text-emerald-600"
                    />
                    <span>Show Ground Truth (dashed green)</span>
                  </label>
                ) : null}
              </div>

              {!imagePreviewUrl ? (
                <div className="mt-4 rounded-xl border border-dashed border-slate-800 bg-[#080D16] p-10 text-center text-xs text-slate-400">
                  Upload an image or pick a dataset sample on the left, then click Run Detection.
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  {/* Vision Inspector Controls: Zoom Lens + Confidence Threshold */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <ZoomIn className="h-3.5 w-3.5 text-[#FACC15]" />
                      <span className="font-semibold text-slate-300">Zoom:</span>
                      {([1, 1.75, 2.5] as const).map((z) => (
                        <button
                          key={z}
                          type="button"
                          onClick={() => setZoomLevel(z)}
                          className={`rounded px-1.5 py-0.5 font-mono font-semibold transition ${
                            zoomLevel === z
                              ? "bg-[#0284C7] text-white"
                              : "bg-slate-800/80 text-slate-400 hover:bg-slate-700/70"
                          }`}
                        >
                          {z}×
                        </button>
                      ))}
                    </div>
                    <label className="flex items-center gap-2 font-medium text-slate-300">
                      <span>Min Confidence: {Math.round(confThreshold * 100)}%</span>
                      <input
                        type="range"
                        min={0.3}
                        max={0.95}
                        step={0.05}
                        value={confThreshold}
                        onChange={(e) => setConfThreshold(Number(e.target.value))}
                        className="h-1 w-24 accent-[#F97316]"
                      />
                    </label>
                  </div>

                  {(() => {
                    const visibleDefects = (imgResult?.defects || []).filter(
                      (d) => (d.confidence ?? 1) >= confThreshold
                    );
                    return (
                      <>
                        <div
                          onMouseMove={(e) => {
                            if (zoomLevel === 1) return;
                            const rect = e.currentTarget.getBoundingClientRect();
                            setZoomOrigin({
                              x: ((e.clientX - rect.left) / rect.width) * 100,
                              y: ((e.clientY - rect.top) / rect.height) * 100,
                            });
                          }}
                          className={`relative mx-auto max-w-md overflow-hidden rounded-xl border border-slate-800 bg-[#080D16] shadow-md ${
                            zoomLevel > 1 ? "cursor-zoom-out" : ""
                          }`}
                        >
                          <div
                            style={{
                              transform: `scale(${zoomLevel})`,
                              transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                            }}
                            className="flex justify-center transition-transform duration-150"
                          >
                            <div className="relative inline-block">
                              <img
                                src={imagePreviewUrl}
                                alt="Track inspection preview"
                                className="block max-h-[440px] max-w-full h-auto w-auto"
                              />
                            {showGroundTruth &&
                              imgResult?.ground_truth_boxes?.map((gt) => (
                                <div
                                  key={gt.id}
                                  style={{
                                    left: `${gt.xPct}%`,
                                    top: `${gt.yPct}%`,
                                    width: `${gt.wPct}%`,
                                    height: `${gt.hPct}%`,
                                  }}
                                  className={`pointer-events-none absolute border-2 border-dashed border-emerald-400 transition-opacity ${
                                    hoveredBoxId ? "opacity-25" : "opacity-100"
                                  }`}
                                >
                                  <span className="inline-block bg-emerald-600/90 px-1 text-[9px] font-semibold text-white">
                                    GT: {gt.category}
                                  </span>
                                </div>
                              ))}
                            {visibleDefects.map((box) => {
                              const isHighlighted = hoveredBoxId === box.id;
                              const isDimmed = hoveredBoxId !== null && !isHighlighted;
                              return (
                                <div
                                  key={box.id}
                                  onMouseEnter={() => setHoveredBoxId(box.id)}
                                  onMouseLeave={() => setHoveredBoxId(null)}
                                  style={{
                                    left: `${box.xPct}%`,
                                    top: `${box.yPct}%`,
                                    width: `${box.wPct}%`,
                                    height: `${box.hPct}%`,
                                  }}
                                  className={`absolute cursor-pointer border-2 transition-all ${
                                    box.severity === "Critical"
                                      ? "border-red-500 bg-red-500/15"
                                      : "border-amber-400 bg-amber-400/15"
                                  } ${isHighlighted ? "z-10 ring-2 ring-white shadow-lg" : ""} ${
                                    isDimmed ? "opacity-20" : "opacity-100"
                                  }`}
                                >
                                  <span
                                    className={`inline-block px-1.5 py-0.5 text-[10px] font-bold text-white ${
                                      box.severity === "Critical" ? "bg-red-600" : "bg-amber-600"
                                    }`}
                                  >
                                    {box.category} ({Math.round((box.confidence || 0) * 100)}%)
                                  </span>
                                </div>
                              );
                            })}
                            </div>
                          </div>
                          {imgRunning ? (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 z-20 bg-[#111827]/25 backdrop-blur-[1px]"
                            >
                              <div className="animate-scanline-y absolute inset-x-0 h-0.5 bg-[#0284C7] shadow-[0_0_16px_3px_rgba(249,115,22,0.88)]" />
                              <span className="liquid-glass-dark absolute bottom-3 left-3 rounded-full px-3 py-1 text-[11px] font-semibold text-amber-200">
                                Scanning track geometry &amp; railhead patches...
                              </span>
                            </div>
                          ) : null}
                        </div>

                        {imgResult ? (
                          <div className="liquid-glass animate-fade-up space-y-2 rounded-xl p-3 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-[#F8FAFC]">
                                {imgResult.model_name} ({imgResult.model_version})
                              </span>
                              <SeverityBadge grade={imgResult.overall_condition} />
                            </div>
                            {visibleDefects.length === 0 ? (
                              <div className="rounded bg-[#0F172A] p-2 text-slate-400">
                                No defect proposals exceeded {Math.round(confThreshold * 100)}% confidence threshold.
                              </div>
                            ) : (
                              visibleDefects.map((d) => (
                                <div
                                  key={d.id}
                                  onMouseEnter={() => setHoveredBoxId(d.id)}
                                  onMouseLeave={() => setHoveredBoxId(null)}
                                  className={`flex cursor-pointer items-center justify-between rounded px-2.5 py-1.5 transition ${
                                    hoveredBoxId === d.id
                                      ? "bg-sky-950/45 ring-1 ring-[#F97316]"
                                      : "bg-[#0F172A] hover:bg-slate-900/70"
                                  }`}
                                >
                                  <span className="font-medium text-slate-200">{d.category}</span>
                                  <div className="flex items-center gap-2">
                                    <SeverityBadge grade={d.severity} />
                                    <span className="font-mono font-semibold tabular-nums">
                                      {((d.confidence || 0) * 100).toFixed(1)}%
                                    </span>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        ) : null}
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
