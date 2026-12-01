import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, FileUp, UploadCloud } from "lucide-react";
import { apiRequest, ApiError, formatUtcDate, type InspectionImport } from "../../lib/api";
import { useAuth } from "../../app/AuthContext";
import { useWorkspaceFilters } from "../../app/FilterContext";
import { ErrorState, LoadingState } from "../../components/DataState";

interface ImportsListResponse {
  items: InspectionImport[];
  total: number;
  page: number;
  page_size: number;
}

export function InspectionsPage() {
  const { user } = useAuth();
  const { buildQueryString } = useWorkspaceFilters();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const importsQuery = useQuery({
    queryKey: ["inspection-imports"],
    queryFn: () => apiRequest<ImportsListResponse>("/inspection-imports?page=1&page_size=25"),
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
      queryClient.invalidateQueries({ queryKey: ["inspection-imports"] });
      navigate(`/app/inspections/${imp.id}${buildQueryString()}`);
    },
    onError: (err) => {
      setUploadError(err instanceof ApiError ? err.message : "Upload failed");
    },
  });

  const canUpload = user?.role === "inspector" || user?.role === "admin";

  const handleUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    uploadMutation.mutate(selectedFile);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Inspection CSV Imports</h1>
          <p className="mt-0.5 text-xs text-slate-600">
            Stage CSV geometry batches, inspect validation rows &amp; duplicates, commit accepted records, and monitor worker scoring.
          </p>
        </div>
        <a
          href="/api/v1/inspection-imports/template"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
        >
          <Download className="h-3.5 w-3.5 text-blue-600" />
          <span>Download CSV Template</span>
        </a>
      </div>

      {/* Drag & Drop Upload Box */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-bold text-slate-900">Stage New Inspection File</h2>
        {!canUpload ? (
          <p className="mt-2 text-xs text-slate-500">
            Only authorized Inspectors or Administrators can upload inspection CSV files.
          </p>
        ) : (
          <form onSubmit={handleUpload} className="mt-3 space-y-3">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) setSelectedFile(dropped);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${
                dragOver
                  ? "border-blue-500 bg-blue-50"
                  : "border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-slate-50"
              }`}
            >
              <UploadCloud className="h-8 w-8 text-blue-600" />
              <div className="mt-2 text-xs font-semibold text-slate-800">
                Drop a track-geometry CSV here, or click to browse
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Supports UTF-8 CSV matching the canonical template (`segment_code`, `inspected_at`, `longitudinal_level_abs_max_mm`)
              </div>
              <input
                type="file"
                accept=".csv,text/csv"
                aria-label="Inspection CSV file"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="sr-only"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3">
              {selectedFile ? (
                <div className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs text-blue-900">
                  <FileSpreadsheet className="h-4 w-4 text-blue-600" />
                  <span className="font-semibold">{selectedFile.name}</span>
                  <span className="tabular-nums text-blue-700">
                    ({(selectedFile.size / 1024).toFixed(1)} KB)
                  </span>
                </div>
              ) : (
                <span className="text-xs text-slate-400">No file selected yet</span>
              )}

              <button
                type="submit"
                disabled={!selectedFile || uploadMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
              >
                <FileUp className="h-3.5 w-3.5" />
                <span>{uploadMutation.isPending ? "Staging..." : "Upload & Stage Preview"}</span>
              </button>
            </div>
          </form>
        )}
        {uploadError ? (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {uploadError}
          </div>
        ) : null}
      </div>

      {/* Import History */}
      {importsQuery.isLoading ? <LoadingState label="Loading import batches..." /> : null}
      {importsQuery.isError ? (
        <ErrorState message={(importsQuery.error as Error).message} onRetry={() => importsQuery.refetch()} />
      ) : null}
      {importsQuery.data ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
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
            <tbody className="divide-y divide-slate-100">
              {importsQuery.data.items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-6 text-center text-slate-500">
                    No CSV imports staged yet. Upload a file above to begin.
                  </td>
                </tr>
              ) : (
                importsQuery.data.items.map((imp) => (
                  <tr key={imp.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-semibold text-blue-700">
                      <Link to={`/app/inspections/${imp.id}${buildQueryString()}`} className="hover:underline">
                        #{imp.id}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">{imp.filename}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          imp.status === "committed"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-amber-200 bg-amber-50 text-amber-800"
                        }`}
                      >
                        {imp.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{imp.accepted_rows}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{imp.duplicate_rows}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{imp.warning_rows}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-red-700">{imp.error_rows}</td>
                    <td className="px-3 py-2.5 text-slate-600">{imp.uploaded_by_name || "—"}</td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-600">{formatUtcDate(imp.created_at, true)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
