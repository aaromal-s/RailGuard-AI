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
      className={`liquid-card flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${
        dragOver
          ? "border-[#FACC15] bg-sky-950/40"
          : "border-slate-700/80 hover:border-[#FACC15]/70"
      }`}
    >
      <UploadCloud className="h-8 w-8 text-[#FACC15]" />
      <div className="mt-2 text-xs font-semibold text-slate-200">{label}</div>
      <div className="mt-0.5 text-[11px] text-slate-400">{hint}</div>
      <input
        type="file"
        accept={accept}
        aria-label={inputAriaLabel}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFileSelect(f);
          e.target.value = "";
        }}
        className="sr-only"
      />
    </label>
  );
}
