import React, { createContext, useContext } from "react";
import { useSearchParams } from "react-router-dom";

interface FilterContextValue {
  corridor: string;
  track: string;
  setCorridor: (corridor: string) => void;
  setTrack: (track: string) => void;
  buildQueryString: (extra?: Record<string, string | undefined>) => string;
}

const FilterContext = createContext<FilterContextValue | null>(null);

export function FilterProvider({ children }: { children: React.ReactNode }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const corridor = searchParams.get("corridor") || "";
  const track = searchParams.get("track") || "";

  const setCorridor = (val: string) => {
    const next = new URLSearchParams(searchParams);
    if (val) next.set("corridor", val);
    else next.delete("corridor");
    setSearchParams(next, { replace: true });
  };

  const setTrack = (val: string) => {
    const next = new URLSearchParams(searchParams);
    if (val) next.set("track", val);
    else next.delete("track");
    setSearchParams(next, { replace: true });
  };

  const buildQueryString = (extra?: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    if (corridor) p.set("corridor", corridor);
    if (track) p.set("track", track);
    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        if (v) p.set(k, v);
      }
    }
    const qs = p.toString();
    return qs ? `?${qs}` : "";
  };

  return (
    <FilterContext.Provider value={{ corridor, track, setCorridor, setTrack, buildQueryString }}>
      {children}
    </FilterContext.Provider>
  );
}

export function useWorkspaceFilters() {
  const ctx = useContext(FilterContext);
  if (!ctx) throw new Error("useWorkspaceFilters must be used inside FilterProvider");
  return ctx;
}
