import React, { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Compass,
  Lock,
  Shield,
  Sparkles,
  TrendingUp,
  Wrench,
} from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { ApiError } from "../../lib/api";

const CAPABILITIES = [
  {
    id: "severity",
    title: "1. Current Severity",
    badge: "Bagging + SHAP",
    metric: "0.9655 Macro F1 · 1.00 High Recall",
    summary:
      "Class-weighted supervised ensemble grading Normal, Low, Moderate, and High across 100 m geometry channels with local SHAP driver attributions.",
    icon: Sparkles,
  },
  {
    id: "future",
    title: "2. Future Condition",
    badge: "30-Day Horizon",
    metric: "Point-in-Time Ridge / RF",
    summary:
      "Forecasts longitudinal-level abs max (mm) at day +30 while enforcing maintenance coverage checks and post-repair forecast staleness.",
    icon: TrendingUp,
  },
  {
    id: "priority",
    title: "3. Maintenance Priority",
    badge: "Policy-Driven",
    metric: "Grade → Δ Forecast → Exposure",
    summary:
      "Ranks segments transparently with human-readable priority evidence and links directly to Open → Assigned → In Progress → Closed work orders.",
    icon: Compass,
  },
  {
    id: "trend",
    title: "4. Corridor Trend",
    badge: "ARIMA Backtest",
    metric: "0.91 mm Backtest MAE",
    summary:
      "Tracks monthly panel-controlled corridor medians with rolling-origin ARIMA vs trailing moving-average backtests and 95% intervals.",
    icon: BarChart3,
  },
];

export function LandingAndSignInPage() {
  const { user, demoMode, loading, login, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activeCap, setActiveCap] = useState("severity");

  if (!loading && user) {
    return <Navigate to="/app/overview" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate("/app/overview");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign in failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async (role: "inspector" | "planner" | "admin") => {
    setError(null);
    setSubmitting(true);
    try {
      await demoLogin(role);
      navigate("/app/overview");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Demo entry failed");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedCap = CAPABILITIES.find((c) => c.id === activeCap) || CAPABILITIES[0];

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Ambient architectural background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-1/3 h-96 w-96 rounded-full bg-blue-600/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-1/4 h-80 w-80 rounded-full bg-indigo-600/10 blur-3xl"
      />

      <div className="relative mx-auto grid min-h-screen max-w-6xl items-center gap-10 px-4 py-10 lg:grid-cols-12 lg:px-8">
        {/* Interactive Corridor Showcase */}
        <div className="space-y-6 lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3.5 py-1 text-xs font-medium text-blue-300">
            <Activity className="h-3.5 w-3.5 text-blue-400" />
            <span>Academic Decision-Support Platform · Corridor CORR-01</span>
          </div>

          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl lg:leading-tight">
            AI-Based Adaptive Railway Track Defect Severity Assessment &amp; Predictive Maintenance
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-slate-300">
            An interactive track-geometry intelligence console combining supervised defect grading,
            30-day longitudinal degradation forecasts, SHAP explainability, and closed-loop work orders.
          </p>

          {/* Animated SVG Track Corridor Preview */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-4 shadow-xl">
            <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-mono font-semibold text-slate-200">CORR-01 SCHEMATIC TELEMETRY</span>
              <span className="inline-flex items-center gap-1.5 text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-rail-pulse" />
                24 Segments · EN 13848 D1
              </span>
            </div>
            <svg viewBox="0 0 640 92" className="w-full">
              <rect x="0" y="16" width="640" height="60" rx="8" fill="#0b1120" stroke="#1e293b" />
              <line x1="20" y1="36" x2="620" y2="36" stroke="#334155" strokeWidth="3" />
              <line x1="20" y1="56" x2="620" y2="56" stroke="#334155" strokeWidth="3" />
              {[
                { x: 24, c: "#64748b", label: "0m" },
                { x: 74, c: "#f59e0b", label: "100m" },
                { x: 124, c: "#dc2626", label: "200m" },
                { x: 174, c: "#f59e0b", label: "300m" },
                { x: 224, c: "#dc2626", label: "400m" },
                { x: 274, c: "#2563eb", label: "500m" },
                { x: 324, c: "#2563eb", label: "600m" },
                { x: 374, c: "#dc2626", label: "700m" },
                { x: 424, c: "#dc2626", label: "800m" },
                { x: 474, c: "#dc2626", label: "900m" },
                { x: 524, c: "#f59e0b", label: "1000m" },
                { x: 574, c: "#64748b", label: "1100m" },
              ].map((b) => (
                <g key={b.label}>
                  <rect x={b.x} y="27" width="42" height="38" rx="5" fill={b.c} opacity="0.88" />
                  <text
                    x={b.x + 21}
                    y="50"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="10"
                    fontFamily="monospace"
                    fontWeight="700"
                  >
                    {b.label}
                  </text>
                </g>
              ))}
            </svg>
          </div>

          {/* Interactive 4-Question Explorer */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {CAPABILITIES.map((cap) => {
                const Icon = cap.icon;
                const active = cap.id === activeCap;
                return (
                  <button
                    key={cap.id}
                    type="button"
                    onClick={() => setActiveCap(cap.id)}
                    className={`rounded-lg border p-2.5 text-left transition ${
                      active
                        ? "border-blue-500 bg-blue-600/15 text-white shadow-sm"
                        : "border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? "text-blue-400" : "text-slate-500"}`} />
                    <div className="mt-1.5 text-xs font-semibold">{cap.title}</div>
                  </button>
                );
              })}
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">{selectedCap.title}</span>
                <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 font-mono text-[11px] text-blue-300">
                  {selectedCap.metric}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{selectedCap.summary}</p>
            </div>
          </div>
        </div>

        {/* Sign-In Card Column */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-slate-200/10 bg-white p-6 text-slate-900 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Lock className="h-4 w-4 text-blue-600" />
                <span>Operations Console Sign In</span>
              </div>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                v1.0
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Authenticate with your assigned inspector, planner, or administrator account.
            </p>

            {error ? (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700" htmlFor="login-email">
                  Email address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="inspector@railtrack.demo"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700" htmlFor="login-password">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
              >
                <span>{submitting ? "Signing in..." : "Sign in"}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {demoMode ? (
              <div className="mt-6 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Demo Sample-Data Role Entry
                  </span>
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                    RailDemo!2026
                  </code>
                </div>
                <div className="mt-3 grid gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDemo("inspector")}
                    className="group flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-xs font-medium text-slate-800 transition hover:border-blue-300 hover:bg-blue-50/60"
                  >
                    <span className="flex items-center gap-2.5">
                      <CheckCircle2 className="h-4 w-4 text-blue-600" />
                      <span>
                        <strong>Inspector</strong> — Upload CSVs &amp; verify severity grades
                      </span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-600" />
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDemo("planner")}
                    className="group flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-xs font-medium text-slate-800 transition hover:border-amber-300 hover:bg-amber-50/60"
                  >
                    <span className="flex items-center gap-2.5">
                      <Wrench className="h-4 w-4 text-amber-600" />
                      <span>
                        <strong>Planner</strong> — Priority queue &amp; work orders
                      </span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-amber-600" />
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDemo("admin")}
                    className="group flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-xs font-medium text-slate-800 transition hover:border-slate-400 hover:bg-slate-100"
                  >
                    <span className="flex items-center gap-2.5">
                      <Shield className="h-4 w-4 text-slate-700" />
                      <span>
                        <strong>Administrator</strong> — Users, audits &amp; model activation
                      </span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-700" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
