import React, { useState } from "react";
import { UploadCloud } from "lucide-react";

export function UploadZone({
  accept,
  label,
  hint,
  onFileSelect,
  inputAriaLabel,
}: {
  accept: string;
  label: string;
  hint: string;
  onFileSelect: (file: File) => void;
  inputAriaLabel: string;
}) {
  const [dragOver, setDragOver] = useState(false);

  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f) onFileSelect(f);
      }}
      className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${
        dragOver
          ? "border-[#2376E8] bg-blue-50"
          : "border-slate-300 bg-[#F3F6FA] hover:border-[#2376E8]/70 hover:bg-slate-50"
      }`}
    >
      <UploadCloud className="h-8 w-8 text-[#2376E8]" />
      <div className="mt-2 text-xs font-semibold text-slate-800">{label}</div>
      <div className="mt-0.5 text-[11px] text-slate-500">{hint}</div>
      <input
        type="file"
        accept={accept}
        aria-label={inputAriaLabel}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFileSelect(f);
        }}
        className="sr-only"
      />
    </label>
  );
}
