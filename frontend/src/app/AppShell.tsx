import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  BrainCircuit,
  ChevronRight,
  ClipboardList,
  FileUp,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Search,
  Settings,
  User as UserIcon,
  Wrench,
  X,
} from "lucide-react";
import { apiRequest, type Corridor, type SegmentSummary } from "../lib/api";
import { useAuth } from "./AuthContext";
import { useWorkspaceFilters } from "./FilterContext";
import { NotificationDropdown } from "../components/NotificationDropdown";
import { SeverityBadge } from "../components/SeverityBadge";

const NAV_ITEMS = [
  { to: "/app/overview", label: "Overview", icon: LayoutDashboard, roles: ["inspector", "planner", "admin"] },
  { to: "/app/inspections", label: "Inspections", icon: FileUp, roles: ["inspector", "planner", "admin"] },
  { to: "/app/network", label: "Track Segments", icon: MapPin, roles: ["inspector", "planner", "admin"] },
  { to: "/app/predictions", label: "AI Predictions", icon: BrainCircuit, roles: ["inspector", "planner", "admin"] },
  { to: "/app/maintenance/queue", label: "Priority Queue", icon: ClipboardList, roles: ["inspector", "planner", "admin"] },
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
  "work-orders": "Work Orders",
  analytics: "Analytics & Reports",
  trends: "Corridor Trends",
  models: "Model Evaluation & Reports",
  admin: "Settings & Governance",
  settings: "Settings & Governance",
};

export function AppShell() {
  const { user, demoMode, logout } = useAuth();
  const { corridor, track, setCorridor, setTrack, buildQueryString } = useWorkspaceFilters();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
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
                  ? "bg-[#2376E8] text-white shadow-sm"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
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
    <div className="flex min-h-screen bg-[#F3F6FA] text-slate-900">
      {/* Dark Navy Sidebar (#101D30) */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-slate-800/60 bg-[#101D30] text-slate-100 transition-all lg:flex ${
          sidebarCollapsed ? "w-16" : "w-64"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-3.5">
          <Link to={`/app/overview${preserveFilterSearch}`} className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2376E8] text-white">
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
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>

        {renderSidebarLinks(undefined, sidebarCollapsed)}

        {!sidebarCollapsed ? (
          <div className="mx-3 mb-3 rounded-lg border border-white/10 bg-white/5 p-3 text-xs">
            <div className="font-semibold text-white truncate">{user?.full_name}</div>
            <div className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-blue-300">
              {user?.role}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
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
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative flex w-64 flex-col bg-[#101D30] text-slate-100 shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2376E8] text-white">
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
                className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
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
                className="mt-2 inline-flex items-center gap-1.5 rounded bg-white/10 px-2.5 py-1.5 text-slate-200 hover:bg-white/20"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Global Search Modal */}
      {searchOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/40 px-4 pt-20 backdrop-blur-md"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="liquid-glass animate-fade-up w-full max-w-lg overflow-hidden rounded-2xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                autoFocus
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="Search segment ID, track (UP/DOWN), or condition..."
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
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs hover:bg-slate-50"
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

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="liquid-glass sticky top-0 z-30 border-b border-white/70 px-4 py-2.5 lg:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>

              {/* Breadcrumbs */}
              <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-xs text-slate-500 sm:flex">
                <Link to={`/app/overview${preserveFilterSearch}`} className="font-medium text-slate-600 hover:text-[#2376E8]">
                  RailGuard AI
                </Link>
                {breadcrumbs.map((b) => (
                  <span key={b.to} className="flex items-center gap-1.5">
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    {b.isLast ? (
                      <span className="font-semibold text-slate-900">{b.label}</span>
                    ) : (
                      <Link to={b.to} className="hover:text-[#2376E8]">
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
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-[#F3F6FA] px-2.5 py-1.5 text-xs text-slate-500 hover:border-slate-300"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Global search...</span>
                <kbd className="hidden rounded border border-slate-300 bg-white px-1 font-mono text-[10px] md:inline">
                  Ctrl+K
                </kbd>
              </button>

              <select
                aria-label="Corridor filter"
                value={corridor}
                onChange={(e) => setCorridor(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#2376E8] focus:outline-none"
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
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#2376E8] focus:outline-none"
              >
                <option value="">All tracks</option>
                {availableTracks.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <NotificationDropdown />

              {/* User Profile Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#2376E8] text-[10px] font-bold text-white">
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
                      <div className="border-b border-slate-100 px-2.5 py-2">
                        <div className="font-semibold text-slate-900">{user?.full_name}</div>
                        <div className="text-[11px] text-slate-500">{user?.email}</div>
                        {demoMode ? (
                          <div className="mt-1 inline-block rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-[#2376E8]">
                            Simulated Academic Demo
                          </div>
                        ) : null}
                      </div>
                      <Link
                        to={`/app/admin${preserveFilterSearch}`}
                        onClick={() => setProfileMenuOpen(false)}
                        className="mt-1 flex items-center gap-2 rounded-lg px-2.5 py-2 text-slate-700 hover:bg-slate-50"
                      >
                        <UserIcon className="h-3.5 w-3.5" />
                        <span>Profile &amp; Settings</span>
                      </Link>
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-red-700 hover:bg-red-50"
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
