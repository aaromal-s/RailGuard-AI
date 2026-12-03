import React, { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Radar,
  Shield,
  TrendingUp,
  Wrench,
} from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { ApiError } from "../../lib/api";
import { Modal } from "../../components/Modal";

export function LandingAndSignInPage() {
  const { user, demoMode, loading, login, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotSent, setForgotSent] = useState(false);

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

  return (
    <div className="grid min-h-screen bg-[#0C0A09] text-[#F8FAFC] lg:grid-cols-12">
      {/* Left Split: Volcanic Railway Infrastructure Showcase */}
      <div className="relative flex flex-col justify-between overflow-hidden bg-[#120F0D] p-8 text-white lg:col-span-7 lg:p-12">
        <img
          src="/railway-hero.jpg"
          alt="High-speed railway track corridor"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover opacity-30"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-[#0C0A09]/92 via-[#18120E]/82 to-[#0C0A09]/95"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-[#F97316]/15 blur-3xl"
        />

        {/* Brand Header Bar */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#F97316] to-[#EA580C] text-white shadow-lg shadow-orange-950/50">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <div className="text-lg font-bold tracking-tight text-[#F8FAFC]">RailGuard AI</div>
              <div className="text-xs text-slate-400">
                Intelligent Railway Track Monitoring &amp; Maintenance
              </div>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-950/45 px-3 py-1 font-mono text-[11px] font-semibold text-emerald-300 backdrop-blur-md">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>CORR-01 Telemetry Online</span>
          </span>
        </div>

        {/* Center Hero Headline + Architecture Bento Strip */}
        <div className="relative z-10 my-10 max-w-2xl space-y-6">
          <div className="space-y-4">
            <span className="liquid-glass-dark inline-flex items-center gap-2 rounded-full border border-orange-500/35 px-3.5 py-1 text-xs font-medium text-[#FACC15]">
              <Radar className="h-3.5 w-3.5 text-[#F97316]" />
              <span>EN 13848 Track Geometry · Corridor CORR-01</span>
            </span>

            <h1 className="text-3xl font-bold tracking-tight text-[#F8FAFC] sm:text-4xl lg:text-[2.6rem] lg:leading-[1.12]">
              Predictive Track Integrity &amp;{" "}
              <span className="bg-gradient-to-r from-[#F97316] via-[#FB923C] to-[#FACC15] bg-clip-text text-transparent">
                Defect Severity Intelligence
              </span>
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-slate-300">
              Ingest track-recording vehicle inspections, validate EN 13848 geometry measurements,
              inspect SHAP-explained severity classifications and YOLOv8 surface detections, evaluate
              30-day deterioration horizons, and dispatch maintenance interventions.
            </p>
          </div>

          {/* Live System Pipeline Summary Card */}
          <div className="liquid-glass-dark grid gap-2.5 rounded-2xl border border-stone-800/90 p-3.5 sm:grid-cols-4">
            <div className="rounded-xl border border-stone-800/80 bg-[#0C0A09]/70 px-3 py-2">
              <div className="font-mono text-[10px] uppercase text-slate-400">Network Twin</div>
              <div className="mt-0.5 text-sm font-bold text-[#F8FAFC]">24 Segments</div>
              <div className="text-[10px] text-[#FACC15]">UP &amp; DOWN · 25 m chord</div>
            </div>
            <div className="rounded-xl border border-stone-800/80 bg-[#0C0A09]/70 px-3 py-2">
              <div className="font-mono text-[10px] uppercase text-slate-400">Severity ML</div>
              <div className="mt-0.5 text-sm font-bold text-[#F8FAFC]">Bagging + SHAP</div>
              <div className="text-[10px] text-emerald-400">98.6% Test Acc.</div>
            </div>
            <div className="rounded-xl border border-stone-800/80 bg-[#0C0A09]/70 px-3 py-2">
              <div className="font-mono text-[10px] uppercase text-slate-400">Vision Dataset</div>
              <div className="mt-0.5 text-sm font-bold text-[#F8FAFC]">YOLOv8 v18i</div>
              <div className="text-[10px] text-[#F97316]">10 Defect Classes</div>
            </div>
            <div className="rounded-xl border border-stone-800/80 bg-[#0C0A09]/70 px-3 py-2">
              <div className="font-mono text-[10px] uppercase text-slate-400">Forecasting</div>
              <div className="mt-0.5 text-sm font-bold text-[#F8FAFC]">30-Day Horizon</div>
              <div className="text-[10px] text-slate-300">Repair-Stale Gated</div>
            </div>
          </div>
        </div>

        {/* Bottom 3 Capability Glass Cards */}
        <div className="relative z-10 grid gap-3 border-t border-stone-800/80 pt-5 text-xs sm:grid-cols-3">
          <div className="rounded-xl border border-stone-800/70 bg-[#0C0A09]/55 p-3 backdrop-blur-sm">
            <div className="flex items-center gap-1.5 font-semibold text-[#F8FAFC]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#FACC15]" />
              <span>Severity Classification</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Class-weighted EN 13848 models with inspector sign-off &amp; TSR advisories
            </p>
          </div>
          <div className="rounded-xl border border-stone-800/70 bg-[#0C0A09]/55 p-3 backdrop-blur-sm">
            <div className="flex items-center gap-1.5 font-semibold text-[#F8FAFC]">
              <TrendingUp className="h-3.5 w-3.5 text-[#F97316]" />
              <span>30-Day Forecasting</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Point-in-time horizons gated by maintenance coverage &amp; repair staleness
            </p>
          </div>
          <div className="rounded-xl border border-stone-800/70 bg-[#0C0A09]/55 p-3 backdrop-blur-sm">
            <div className="flex items-center gap-1.5 font-semibold text-[#F8FAFC]">
              <Cpu className="h-3.5 w-3.5 text-emerald-400" />
              <span>Corridor Analytics</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              GeoJSON alignment twin, TRV waveforms &amp; panel-controlled ARIMA trends
            </p>
          </div>
        </div>
      </div>

      {/* Right Split: Sign-In Liquid Glass Card */}
      <div className="relative flex items-center justify-center overflow-hidden border-l border-stone-900 bg-[#0C0A09] p-6 lg:col-span-5 lg:p-12">
        <div
          aria-hidden="true"
          className="animate-float-orb pointer-events-none absolute -right-16 -top-12 h-64 w-64 rounded-full bg-[#F97316]/18 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="animate-float-orb pointer-events-none absolute -bottom-16 -left-16 h-64 w-64 rounded-full bg-[#FACC15]/12 blur-3xl [animation-delay:-3s]"
        />

        <div className="liquid-glass animate-fade-up relative z-10 w-full max-w-md rounded-2xl border border-stone-800 border-t-2 border-t-[#F97316] p-7 shadow-2xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-base font-bold text-[#F8FAFC]">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-950/60 text-[#FACC15]">
                <Lock className="h-3.5 w-3.5" />
              </span>
              <span>Sign in to RailGuard AI</span>
            </div>
            <span className="rounded-full border border-stone-700 bg-stone-900/90 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#FACC15]">
              v1.0
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            Enter your credentials to access the track operations workspace.
          </p>

          {error ? (
            <div className="mt-4 rounded-xl border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300" htmlFor="login-email">
                Email address
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="inspector@railtrack.demo"
                  className="w-full rounded-xl border border-stone-700/90 bg-[#14110F] py-2.5 pl-9 pr-3 text-sm text-[#F8FAFC] placeholder:text-slate-500 transition focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-[#F97316]/25"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-300" htmlFor="login-password">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setForgotSent(false);
                    setForgotOpen(true);
                  }}
                  className="text-xs font-medium text-[#FACC15] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative mt-1.5">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-xl border border-stone-700/90 bg-[#14110F] py-2.5 pl-9 pr-10 text-sm text-[#F8FAFC] placeholder:text-slate-500 transition focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-[#F97316]/25"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-[#FACC15]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-950/40 transition hover:brightness-110 disabled:opacity-60"
            >
              <span>{submitting ? "Signing in..." : "Sign in"}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {demoMode ? (
            <div className="mt-6 border-t border-stone-800/90 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Demo Sample-Data Role Entry
                </span>
                <code className="rounded-md border border-stone-700/80 bg-[#14110F] px-2 py-0.5 font-mono text-[10px] text-[#FACC15]">
                  RailDemo!2026
                </code>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Uses seeded synthetic academic records for CORR-01.
              </p>

              <div className="mt-3 grid gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemo("inspector")}
                  className="group flex items-center justify-between rounded-xl border border-stone-800 bg-[#120F0D] px-3.5 py-2.5 text-left text-xs font-medium text-slate-200 transition hover:border-[#F97316]/60 hover:bg-orange-950/35"
                >
                  <span className="flex items-center gap-2.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-950/60 text-[#FACC15]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    </span>
                    <span>
                      <strong className="text-[#F8FAFC]">Inspector</strong>{" "}
                      <span className="text-slate-400">— Upload inspections &amp; verify grades</span>
                    </span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-[#FACC15]" />
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemo("planner")}
                  className="group flex items-center justify-between rounded-xl border border-stone-800 bg-[#120F0D] px-3.5 py-2.5 text-left text-xs font-medium text-slate-200 transition hover:border-[#F97316]/60 hover:bg-orange-950/35"
                >
                  <span className="flex items-center gap-2.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-orange-950/60 text-[#F97316]">
                      <Wrench className="h-3.5 w-3.5" />
                    </span>
                    <span>
                      <strong className="text-[#F8FAFC]">Planner</strong>{" "}
                      <span className="text-slate-400">— Maintenance priority &amp; work orders</span>
                    </span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-[#F97316]" />
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemo("admin")}
                  className="group flex items-center justify-between rounded-xl border border-stone-800 bg-[#120F0D] px-3.5 py-2.5 text-left text-xs font-medium text-slate-200 transition hover:border-stone-500/70 hover:bg-stone-900/75"
                >
                  <span className="flex items-center gap-2.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-stone-800 text-slate-200">
                      <Shield className="h-3.5 w-3.5" />
                    </span>
                    <span>
                      <strong className="text-[#F8FAFC]">Administrator</strong>{" "}
                      <span className="text-slate-400">— Users, models &amp; settings</span>
                    </span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-[#F8FAFC]" />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <Modal open={forgotOpen} title="Reset Account Password" onClose={() => setForgotOpen(false)}>
        {forgotSent ? (
          <div className="space-y-3 text-xs text-slate-300">
            <p className="rounded-lg border border-emerald-500/35 bg-emerald-950/45 p-3 text-emerald-300">
              In production deployments, a password reset link is dispatched to <strong>{forgotEmail}</strong>. For
              this academic demo, contact your administrator or use the seeded role entry buttons.
            </p>
            <button
              type="button"
              onClick={() => setForgotOpen(false)}
              className="w-full rounded-lg bg-[#F97316] py-2 text-xs font-semibold text-white"
            >
              Return to Sign In
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setForgotSent(true);
            }}
            className="space-y-3 text-xs"
          >
            <p className="text-slate-400">
              Enter your institutional email address to request a credential reset from the RailGuard AI administrator.
            </p>
            <input
              type="email"
              required
              value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)}
              placeholder="name@rail-authority.org"
              className="w-full rounded-lg border border-stone-700 bg-[#14110F] px-3 py-2 text-xs text-[#F8FAFC]"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#F97316] py-2 font-semibold text-white hover:bg-[#EA580C]"
            >
              Request Reset
            </button>
          </form>
        )}
      </Modal>
    </div>
  );
}
