import { AlertCircle, Loader2 } from "lucide-react";

export function LoadingState({ label = "Loading operational data..." }: { label?: string }) {
  return (
    <div className="liquid-glass animate-fade-up flex items-center gap-2.5 rounded-2xl p-6 text-sm text-slate-300">
      <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="liquid-glass animate-fade-up flex flex-wrap items-center justify-between gap-3 rounded-2xl border-red-500/35 bg-red-950/50 p-4 text-sm text-red-200">
      <div className="flex items-center gap-2">
        <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
        <span>{message}</span>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg border border-red-500/35 bg-[#181412] px-3 py-1 text-xs font-medium text-red-300 hover:bg-red-950/75"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="liquid-glass animate-fade-up rounded-2xl border-dashed p-8 text-center">
      <p className="text-sm font-semibold text-slate-200">{title}</p>
      <p className="mt-1 text-xs text-slate-400">{description}</p>
    </div>
  );
}
