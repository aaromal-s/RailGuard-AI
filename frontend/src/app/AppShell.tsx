import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  BrainCircuit,
  ChevronRight,
  ClipboardList,
  Command,
  FileUp,
  LayoutDashboard,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Search,
  Settings,
  SlidersHorizontal,
  User as UserIcon,
  Wrench,
  X,
} from "lucide-react";
import { apiRequest, type Corridor, type SegmentSummary } from "../lib/api";
import { useAuth } from "./AuthContext";
import { useWorkspaceFilters } from "./FilterContext";
import { NotificationDropdown } from "../components/NotificationDropdown";
import { SeverityBadge } from "../components/SeverityBadge";

interface QuickCommand {
  id: string;
  label: string;
  hint: string;
  to: string;
}

const BASE_COMMANDS: QuickCommand[] = [
  { id: "cmd-overview", label: "Corridor Operations Overview", hint: "Dashboard", to: "/app/overview" },
  { id: "cmd-csv", label: "Upload Inspection CSV", hint: "Inspections", to: "/app/inspections?tab=csv" },
  { id: "cmd-vision", label: "Run Image Defect Detection", hint: "Vision AI", to: "/app/inspections?tab=image" },
  { id: "cmd-crit", label: "Review Unreviewed Critical", hint: "Queue Filter", to: "/app/maintenance/queue?severity=High&awaiting_review=true" },
  { id: "cmd-sim", label: "Possession & Tamping Simulator", hint: "What-If Planner", to: "/app/maintenance/simulator" },
  { id: "cmd-wo", label: "Open Maintenance Work Orders", hint: "Planner", to: "/app/maintenance/work-orders" },
  { id: "cmd-trends", label: "Corridor ARIMA Trends & Forecast", hint: "Analytics", to: "/app/analytics/trends" },
  { id: "cmd-models", label: "Model Metrics & CSV/PDF Reports", hint: "Reports", to: "/app/analytics/models" },
  { id: "cmd-admin", label: "Settings, Audit Logs & Models", hint: "Admin", to: "/app/admin" },
];

const NAV_ITEMS = [
  { to: "/app/overview", label: "Overview", icon: LayoutDashboard, roles: ["inspector", "planner", "admin"] },
  { to: "/app/inspections", label: "Inspections", icon: FileUp, roles: ["inspector", "planner", "admin"] },
  { to: "/app/network", label: "Track Segments", icon: MapPin, roles: ["inspector", "planner", "admin"] },
  { to: "/app/predictions", label: "AI Predictions", icon: BrainCircuit, roles: ["inspector", "planner", "admin"] },
  { to: "/app/maintenance/queue", label: "Priority Queue", icon: ClipboardList, roles: ["inspector", "planner", "admin"] },
  { to: "/app/maintenance/simulator", label: "Tamping Simulator", icon: SlidersHorizontal, roles: ["inspector", "planner", "admin"] },
  { to: "/app/maintenance/work-orders", label: "Work Orders", icon: Wrench, roles: ["inspector", "planner", "admin"] },
  { to: "/app/analytics/models", label: "Analytics & Reports", icon: BarChart3, roles: ["inspector", "planner", "admin"] },
  { to: "/app/admin", label: "Settings", icon: Settings, roles: ["inspector", "planner", "admin"] },
];

const ROUTE_BREADCRUMBS: Record<string, string> = {
  overview: "Overview Dashboard",
  inspections: "Inspections",
  network: "Track Segments",
  segments: "Track Segments",
  predictions: "AI Predictions",
  maintenance: "Maintenance",
  queue: "Priority Queue",
  simulator: "Possession & Tamping Simulator",
  "work-orders": "Work Orders",
  analytics: "Analytics & Reports",
  trends: "Corridor Trends",
  models: "Model Evaluation & Reports",
  admin: "Settings & Governance",
  settings: "Settings & Governance",
};

export function AppShell() {
  const { user, demoMode, demoLogin, logout } = useAuth();
  const { corridor, track, setCorridor, setTrack, buildQueryString } = useWorkspaceFilters();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeCmdIndex, setActiveCmdIndex] = useState(0);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [switchingRole, setSwitchingRole] = useState<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const corridorsQuery = useQuery({
    queryKey: ["corridors"],
    queryFn: () => apiRequest<Corridor[]>("/corridors"),
  });

  const segmentsQuickQuery = useQuery({
    queryKey: ["segments-quick"],
    queryFn: () => apiRequest<SegmentSummary[]>("/segments"),
  });

  const queueStatusQuery = useQuery({
    queryKey: ["scoring-queue-pill"],
    queryFn: () =>
      apiRequest<{
        items: Array<{
          id: number;
          filename: string;
          status: string;
          scoring_progress?: { total: number; pending: number; leased: number; completed: number; failed: number };
        }>;
      }>("/inspection-imports?page=1&page_size=5"),
    refetchInterval: (query) => {
      const items = query.state.data?.items || [];
      const active = items.some(
        (imp) => (imp.scoring_progress?.pending || 0) + (imp.scoring_progress?.leased || 0) > 0
      );
      return active ? 3000 : false;
    },
  });

  const activeScoringJobs = useMemo(() => {
    const items = queueStatusQuery.data?.items || [];
    return items.reduce(
      (sum, imp) => sum + (imp.scoring_progress?.pending || 0) + (imp.scoring_progress?.leased || 0),
      0
    );
  }, [queueStatusQuery.data]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.key === "Escape") {
        setSearchOpen(false);
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const corridors = corridorsQuery.data || [];
  const activeCorridor = corridors.find((c) => c.code === corridor) || corridors[0];
  const availableTracks = activeCorridor?.tracks || ["UP", "DOWN"];
  const preserveFilterSearch = location.search;

  const filteredCommands = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return BASE_COMMANDS.slice(0, 4);
    return BASE_COMMANDS.filter(
      (c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)
    ).slice(0, 5);
  }, [quickQuery]);

  const filteredSegments = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    const all = segmentsQuickQuery.data || [];
    if (!q) return all.slice(0, 6);
    return all
      .filter(
        (s) =>
          s.segment_code.toLowerCase().includes(q) ||
          s.track_code.toLowerCase().includes(q) ||
          (s.latest.effective_grade || "").toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [quickQuery, segmentsQuickQuery.data]);

  const paletteEntries = useMemo(
    () => [
      ...filteredCommands.map((c) => ({ kind: "cmd" as const, id: c.id, to: c.to, cmd: c })),
      ...filteredSegments.map((s) => ({
        kind: "seg" as const,
        id: `seg-${s.id}`,
        to: `/app/segments/${s.id}${buildQueryString()}`,
        seg: s,
      })),
    ],
    [filteredCommands, filteredSegments, buildQueryString]
  );

  const handleRoleSwitch = async (role: "inspector" | "planner" | "admin") => {
    setSwitchingRole(role);
    try {
      await demoLogin(role);
      queryClient.invalidateQueries();
      setProfileMenuOpen(false);
    } finally {
      setSwitchingRole(null);
    }
  };

  const breadcrumbs = useMemo(() => {
    const parts = location.pathname.replace(/^\/app\/?/, "").split("/").filter(Boolean);
    return parts.map((p, idx) => ({
      label: ROUTE_BREADCRUMBS[p] || (Number.isFinite(Number(p)) ? `#${p}` : p),
      to: `/app/${parts.slice(0, idx + 1).join("/")}${preserveFilterSearch}`,
      isLast: idx === parts.length - 1,
    }));
  }, [location.pathname, preserveFilterSearch]);

  const handleLogout = async () => {
    await logout();
    navigate("/sign-in");
  };

  const renderSidebarLinks = (onNavigate?: () => void, collapsed = false) => (
    <nav className="flex-1 space-y-1 px-2.5 py-4" aria-label="Primary navigation">
      {NAV_ITEMS.filter((item) => !user || item.roles.includes(user.role)).map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={`${item.to}${preserveFilterSearch}`}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            className={({ isActive }) =>
              `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-[#0284C7] text-white shadow-sm"
                  : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            {!collapsed ? <span className="truncate">{item.label}</span> : null}
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="relative flex min-h-screen text-[#F8FAFC]">
      {/* Ambient Atmospheric Orbs for Liquid Glass Refraction */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="animate-float-orb absolute -left-24 -top-24 h-96 w-96 rounded-full bg-[#0284C7]/15 blur-3xl" />
        <div className="animate-float-orb absolute right-10 top-1/3 h-80 w-80 rounded-full bg-[#FACC15]/10 blur-3xl [animation-delay:-3s]" />
        <div className="animate-float-orb absolute -bottom-24 left-1/3 h-96 w-96 rounded-full bg-amber-400/10 blur-3xl [animation-delay:-5s]" />
      </div>

      {/* Liquid Glass Obsidian Sidebar */}
      <aside
        className={`liquid-glass-dark relative z-20 hidden shrink-0 flex-col border-r border-white/10 text-[#F8FAFC] transition-all lg:flex ${
          sidebarCollapsed ? "w-16" : "w-64"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-3.5">
          <Link to={`/app/overview${preserveFilterSearch}`} className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0284C7] text-white">
              <Activity className="h-4 w-4" />
            </div>
            {!sidebarCollapsed ? (
              <div className="min-w-0 leading-tight">
                <div className="truncate text-sm font-bold tracking-tight text-white">RailGuard AI</div>
                <div className="truncate text-[10px] text-slate-400">
                  Track Monitoring &amp; Maintenance
                </div>
              </div>
            ) : null}
          </Link>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label="Toggle sidebar"
            className="rounded p-1 text-slate-400 hover:bg-slate-800/80 hover:text-white"
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>

        {renderSidebarLinks(undefined, sidebarCollapsed)}

        {!sidebarCollapsed ? (
          <div className="liquid-glass mx-3 mb-3 rounded-xl p-3 text-xs">
            <div className="font-semibold text-white truncate">{user?.full_name}</div>
            <div className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-amber-300">
              {user?.role}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        ) : null}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#080D16]/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="liquid-glass-dark relative flex w-64 flex-col text-[#F8FAFC] shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0284C7] text-white">
                  <Activity className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">RailGuard AI</div>
                  <div className="text-[10px] text-slate-400">Track Monitoring</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
                className="rounded p-1 text-slate-400 hover:bg-slate-800/80 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarLinks(() => setMobileOpen(false))}
            <div className="border-t border-white/10 p-3 text-xs">
              <div className="font-medium text-slate-200">{user?.full_name}</div>
              <button
                type="button"
                onClick={handleLogout}
                className="mt-2 inline-flex items-center gap-1.5 rounded bg-[#0F172A]/10 px-2.5 py-1.5 text-slate-200 hover:bg-slate-800/80"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Global Command Palette Modal */}
      {searchOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-[#080D16]/40 px-4 pt-20 backdrop-blur-md"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="liquid-glass animate-fade-up w-full max-w-lg overflow-hidden rounded-2xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                autoFocus
                type="text"
                value={quickQuery}
                onChange={(e) => {
                  setQuickQuery(e.target.value);
                  setActiveCmdIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" && paletteEntries.length > 0) {
                    e.preventDefault();
                    setActiveCmdIndex((i) => (i + 1) % paletteEntries.length);
                  } else if (e.key === "ArrowUp" && paletteEntries.length > 0) {
                    e.preventDefault();
                    setActiveCmdIndex((i) => (i - 1 + paletteEntries.length) % paletteEntries.length);
                  } else if (e.key === "Enter" && paletteEntries[activeCmdIndex]) {
                    e.preventDefault();
                    setSearchOpen(false);
                    setQuickQuery("");
                    navigate(paletteEntries[activeCmdIndex].to);
                  }
                }}
                placeholder="Search segments or type a command (e.g. Upload CSV, Vision, Trends)..."
                className="w-full bg-transparent text-sm text-[#F8FAFC] placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="rounded border border-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400"
              >
                ESC
              </button>
            </div>
            <div className="max-h-80 divide-y divide-slate-800/80 overflow-y-auto">
              {filteredCommands.length > 0 ? (
                <div className="p-1.5">
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Quick Commands
                  </div>
                  {filteredCommands.map((c, idx) => {
                    const isFocused = activeCmdIndex === idx;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          setQuickQuery("");
                          navigate(c.to);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition ${
                          isFocused ? "bg-[#0284C7]/10 text-[#FACC15]" : "text-slate-300 hover:bg-slate-900/70"
                        }`}
                      >
                        <span className="flex items-center gap-2 font-medium">
                          <Command className="h-3.5 w-3.5 opacity-75" />
                          <span>{c.label}</span>
                        </span>
                        <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-slate-400">
                          {c.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <div className="p-1.5">
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Track Segments
                </div>
                {filteredSegments.map((s, sIdx) => {
                  const isFocused = activeCmdIndex === filteredCommands.length + sIdx;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        setQuickQuery("");
                        navigate(`/app/segments/${s.id}${buildQueryString()}`);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition ${
                        isFocused ? "bg-[#0284C7]/10" : "hover:bg-slate-900/70"
                      }`}
                    >
                      <div>
                        <span className="font-mono font-semibold text-[#F8FAFC]">{s.segment_code}</span>
                        <span className="ml-2 text-slate-400">
                          {s.start_chainage_m.toFixed(0)}–{s.end_chainage_m.toFixed(0)} m · {s.track_type}
                        </span>
                      </div>
                      <SeverityBadge grade={s.latest.effective_grade} />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Content Column */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="liquid-glass sticky top-0 z-30 border-b border-slate-800 px-4 py-2.5 lg:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation"
                className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800/80 lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>

              {/* Breadcrumbs */}
              <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-xs text-slate-400 sm:flex">
                <Link to={`/app/overview${preserveFilterSearch}`} className="font-medium text-slate-400 hover:text-[#FACC15]">
                  RailGuard AI
                </Link>
                {breadcrumbs.map((b) => (
                  <span key={b.to} className="flex items-center gap-1.5">
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    {b.isLast ? (
                      <span className="font-semibold text-[#F8FAFC]">{b.label}</span>
                    ) : (
                      <Link to={b.to} className="hover:text-[#FACC15]">
                        {b.label}
                      </Link>
                    )}
                  </span>
                ))}
              </nav>
            </div>

            {/* Global Search, Filters, Notifications, Profile Menu */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-[#080D16] px-2.5 py-1.5 text-xs text-slate-400 hover:border-slate-700"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Global search...</span>
                <kbd className="hidden rounded border border-slate-700 bg-[#0F172A] px-1 font-mono text-[10px] md:inline">
                  Ctrl+K
                </kbd>
              </button>

              <select
                aria-label="Corridor filter"
                value={corridor}
                onChange={(e) => setCorridor(e.target.value)}
                className="rounded-lg border border-slate-800 bg-[#0F172A] px-2.5 py-1.5 text-xs font-medium text-slate-300 focus:border-[#0EA5E9] focus:outline-none"
              >
                <option value="">All corridors</option>
                {corridors.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>

              <select
                aria-label="Track filter"
                value={track}
                onChange={(e) => setTrack(e.target.value)}
                className="rounded-lg border border-slate-800 bg-[#0F172A] px-2.5 py-1.5 text-xs font-medium text-slate-300 focus:border-[#0EA5E9] focus:outline-none"
              >
                <option value="">All tracks</option>
                {availableTracks.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              {activeScoringJobs > 0 ? (
                <Link
                  to={`/app/inspections${preserveFilterSearch}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/40 bg-sky-950/45 px-2.5 py-1 text-[11px] font-semibold text-[#FACC15]"
                >
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Scoring {activeScoringJobs} job(s)</span>
                </Link>
              ) : null}

              <NotificationDropdown />

              {/* User Profile Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0F172A] px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-900/70"
                >
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0284C7] text-[10px] font-bold text-white">
                    {user?.full_name?.[0] || "U"}
                  </span>
                  <span className="hidden md:inline">{user?.role.toUpperCase()}</span>
                </button>
                {profileMenuOpen ? (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setProfileMenuOpen(false)}
                      aria-hidden="true"
                    />
                    <div className="liquid-glass animate-fade-up absolute right-0 z-40 mt-2 w-56 rounded-2xl p-2 text-xs shadow-2xl">
                      <div className="border-b border-slate-800/80 px-2.5 py-2">
                        <div className="font-semibold text-[#F8FAFC]">{user?.full_name}</div>
                        <div className="text-[11px] text-slate-400">{user?.email}</div>
                        {demoMode ? (
                          <div className="mt-1 inline-block rounded bg-sky-950/45 px-1.5 py-0.5 text-[10px] font-medium text-[#FACC15]">
                            Simulated Academic Demo
                          </div>
                        ) : null}
                      </div>
                      {demoMode ? (
                        <div className="border-b border-slate-800/80 px-2.5 py-2">
                          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Quick Role Switch
                          </div>
                          <div className="grid grid-cols-3 gap-1">
                            {(["inspector", "planner", "admin"] as const).map((r) => (
                              <button
                                key={r}
                                type="button"
                                disabled={switchingRole !== null}
                                onClick={() => void handleRoleSwitch(r)}
                                className={`rounded-md px-1.5 py-1 text-[10px] font-semibold capitalize transition ${
                                  user?.role === r
                                    ? "bg-[#0284C7] text-white"
                                    : "bg-slate-800/80 text-slate-300 hover:bg-slate-700/70"
                                }`}
                              >
                                {r}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      <Link
                        to={`/app/admin${preserveFilterSearch}`}
                        onClick={() => setProfileMenuOpen(false)}
                        className="mt-1 flex items-center gap-2 rounded-lg px-2.5 py-2 text-slate-300 hover:bg-slate-900/70"
                      >
                        <UserIcon className="h-3.5 w-3.5" />
                        <span>Profile &amp; Settings</span>
                      </Link>
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-red-400 hover:bg-red-950/50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Sign out</span>
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
