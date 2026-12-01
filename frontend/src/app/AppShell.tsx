import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  ClipboardList,
  FileUp,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Search,
  ShieldCheck,
  TrendingUp,
  Wrench,
  X,
} from "lucide-react";
import { apiRequest, type Corridor, type SegmentSummary } from "../lib/api";
import { useAuth } from "./AuthContext";
import { useWorkspaceFilters } from "./FilterContext";
import { SeverityBadge } from "../components/SeverityBadge";

const NAV_ITEMS = [
  { to: "/app/overview", label: "Overview", icon: LayoutDashboard, roles: ["inspector", "planner", "admin"] },
  { to: "/app/network", label: "Track Network", icon: MapPin, roles: ["inspector", "planner", "admin"] },
  { to: "/app/inspections", label: "Inspections", icon: FileUp, roles: ["inspector", "planner", "admin"] },
  { to: "/app/maintenance/queue", label: "Priority Queue", icon: ClipboardList, roles: ["inspector", "planner", "admin"] },
  { to: "/app/maintenance/work-orders", label: "Work Orders", icon: Wrench, roles: ["inspector", "planner", "admin"] },
  { to: "/app/analytics/trends", label: "Corridor Trends", icon: TrendingUp, roles: ["inspector", "planner", "admin"] },
  { to: "/app/analytics/models", label: "Model Metrics", icon: BarChart3, roles: ["inspector", "planner", "admin"] },
  { to: "/app/admin", label: "Administration", icon: ShieldCheck, roles: ["admin"] },
];

export function AppShell() {
  const { user, demoMode, logout } = useAuth();
  const { corridor, track, setCorridor, setTrack, buildQueryString } = useWorkspaceFilters();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const corridorsQuery = useQuery({
    queryKey: ["corridors"],
    queryFn: () => apiRequest<Corridor[]>("/corridors"),
  });

  const segmentsQuickQuery = useQuery({
    queryKey: ["segments-quick"],
    queryFn: () => apiRequest<SegmentSummary[]>("/segments"),
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.key === "Escape") {
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const corridors = corridorsQuery.data || [];
  const activeCorridor = corridors.find((c) => c.code === corridor) || corridors[0];
  const availableTracks = activeCorridor?.tracks || ["UP", "DOWN"];
  const preserveFilterSearch = location.search;

  const filteredSegments = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    const all = segmentsQuickQuery.data || [];
    if (!q) return all.slice(0, 8);
    return all
      .filter(
        (s) =>
          s.segment_code.toLowerCase().includes(q) ||
          s.track_code.toLowerCase().includes(q) ||
          (s.latest.effective_grade || "").toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [quickQuery, segmentsQuickQuery.data]);

  const handleLogout = async () => {
    await logout();
    navigate("/sign-in");
  };

  const renderSidebarLinks = (onNavigate?: () => void) => (
    <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Primary navigation">
      {NAV_ITEMS.filter((item) => !user || item.roles.includes(user.role)).map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={`${item.to}${preserveFilterSearch}`}
            onClick={onNavigate}
            className={({ isActive }) =>
              `group flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-all ${
                isActive
                  ? "bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-md shadow-blue-950/40"
                  : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0 transition-transform group-hover:scale-105" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Graphite Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-950 text-slate-100 lg:flex">
        <div className="flex h-14 items-center justify-between border-b border-slate-800/90 px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/20 ring-1 ring-blue-500/40">
              <Activity className="h-4 w-4 text-blue-400" />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-bold tracking-tight text-white">RailTrack AI</div>
              <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                Track Cockpit
              </div>
            </div>
          </div>
          <span
            className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400 ring-1 ring-emerald-500/30"
            title="API and scoring queue active"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-rail-pulse" />
            Live
          </span>
        </div>

        {renderSidebarLinks()}

        <div className="mx-3 mb-3 rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
              {user?.full_name?.[0] || "U"}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold text-slate-100">{user?.full_name}</div>
              <div className="text-[10px] font-medium uppercase tracking-wider text-blue-400">
                {user?.role}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative flex w-64 flex-col bg-slate-950 text-slate-100 shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-slate-800 px-4">
              <div className="flex items-center gap-2">
                <Activity className="h-5 w-5 text-blue-400" />
                <span className="text-sm font-bold">RailTrack AI</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarLinks(() => setMobileOpen(false))}
            <div className="border-t border-slate-800 p-3 text-xs">
              <div className="font-medium text-slate-200">{user?.full_name}</div>
              <button
                type="button"
                onClick={handleLogout}
                className="mt-2 inline-flex items-center gap-1.5 rounded bg-slate-800 px-2.5 py-1.5 text-slate-200 hover:bg-slate-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Quick Jump Modal */}
      {searchOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-20 backdrop-blur-sm"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                autoFocus
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="Jump to segment code, track (UP/DOWN), or grade..."
                className="w-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-500"
              >
                ESC
              </button>
            </div>
            <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
              {filteredSegments.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      setQuickQuery("");
                      navigate(`/app/segments/${s.id}${buildQueryString()}`);
                    }}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs hover:bg-blue-50"
                  >
                    <div>
                      <span className="font-mono font-semibold text-slate-900">{s.segment_code}</span>
                      <span className="ml-2 text-slate-500">
                        {s.start_chainage_m.toFixed(0)}–{s.end_chainage_m.toFixed(0)} m · {s.track_type}
                      </span>
                    </div>
                    <SeverityBadge grade={s.latest.effective_grade} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/90 bg-white/95 px-4 py-2.5 backdrop-blur lg:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <span>Corridor</span>
                <select
                  aria-label="Corridor filter"
                  value={corridor}
                  onChange={(e) => setCorridor(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 shadow-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="">All corridors</option>
                  {corridors.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <span>Track</span>
                <select
                  aria-label="Track filter"
                  value={track}
                  onChange={(e) => setTrack(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 shadow-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="">All tracks</option>
                  {availableTracks.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-500 transition hover:border-slate-300 hover:bg-slate-100 sm:inline-flex"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Quick jump segment...</span>
              <kbd className="rounded border border-slate-300 bg-white px-1 font-mono text-[10px] text-slate-500">
                Ctrl+K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {demoMode ? (
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-medium text-blue-800">
                Demo Mode · Synthetic Corridor
              </span>
            ) : null}
            <span className="hidden rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700 sm:inline">
              {user?.role.toUpperCase()}
            </span>
          </div>
        </header>

        <main className="rail-grid-bg flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
