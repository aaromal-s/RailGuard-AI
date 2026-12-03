import React, { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Activity, ArrowRight, CheckCircle2, Lock, Shield, Wrench } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { ApiError } from "../../lib/api";
import { Modal } from "../../components/Modal";

export function LandingAndSignInPage() {
  const { user, demoMode, loading, login, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
    <div className="grid min-h-screen bg-[#0C0A09] lg:grid-cols-12">
      {/* Left Split: Railway Infrastructure Hero */}
      <div className="relative flex flex-col justify-between overflow-hidden bg-[#1C1917] p-8 text-white lg:col-span-7 lg:p-12">
        <img
          src="/railway-hero.jpg"
          alt="High-speed railway track corridor"
          className="absolute inset-0 h-full w-full object-cover opacity-35"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[#1C1917]/75"
        />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F97316] text-white shadow-sm">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <div className="text-lg font-bold tracking-tight text-white">RailGuard AI</div>
            <div className="text-xs text-slate-300">
              Intelligent Railway Track Monitoring &amp; Maintenance
            </div>
          </div>
        </div>

        <div className="relative z-10 my-10 max-w-xl space-y-4">
          <span className="liquid-glass-dark inline-flex items-center rounded-full px-3 py-1 text-xs font-medium text-amber-200">
            EN 13848 Track Geometry · Corridor CORR-01
          </span>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Predictive Track Integrity &amp; Defect Severity Intelligence
          </h1>
          <p className="text-sm leading-relaxed text-slate-200">
            Ingest track-recording vehicle inspections, validate geometry measurements, inspect
            SHAP-explained severity classifications, evaluate 30-day deterioration horizons, and
            prioritize interventions across your rail network.
          </p>
        </div>

        <div className="relative z-10 grid gap-3 border-t border-white/15 pt-6 text-xs text-slate-300 sm:grid-cols-3">
          <div>
            <div className="font-semibold text-white">Severity Classification</div>
            <p className="mt-0.5 text-slate-300">Class-weighted models with inspector sign-off</p>
          </div>
          <div>
            <div className="font-semibold text-white">30-Day Forecasting</div>
            <p className="mt-0.5 text-slate-300">Gated by maintenance coverage &amp; repair staleness</p>
          </div>
          <div>
            <div className="font-semibold text-white">Corridor Analytics</div>
            <p className="mt-0.5 text-slate-300">Panel-controlled ARIMA trend backtesting</p>
          </div>
        </div>
      </div>

      {/* Right Split: Sign-In Card */}
      <div className="relative flex items-center justify-center overflow-hidden p-6 lg:col-span-5 lg:p-12">
        <div
          aria-hidden="true"
          className="animate-float-orb pointer-events-none -right-16 -top-12 absolute h-64 w-64 rounded-full bg-[#F97316]/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="animate-float-orb pointer-events-none -bottom-16 -left-16 absolute h-64 w-64 rounded-full bg-[#FACC15]/12 blur-3xl [animation-delay:-3s]"
        />
        <div className="liquid-glass animate-fade-up relative z-10 w-full max-w-md rounded-2xl p-7 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-base font-bold text-[#F8FAFC]">
              <Lock className="h-4 w-4 text-[#FACC15]" />
              <span>Sign in to RailGuard AI</span>
            </div>
            <span className="rounded bg-stone-800/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-400">
              v1.0
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Enter your credentials to access the track operations workspace.
          </p>

          {error ? (
            <div className="mt-4 rounded-lg border border-red-500/35 bg-red-950/50 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300" htmlFor="login-email">
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="inspector@railtrack.demo"
                className="mt-1 w-full rounded-lg border border-stone-700 px-3 py-2 text-sm focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-[#F97316]/20"
              />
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
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="mt-1 w-full rounded-lg border border-stone-700 px-3 py-2 text-sm focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-[#F97316]/20"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#F97316] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#EA580C] disabled:opacity-60"
            >
              <span>{submitting ? "Signing in..." : "Sign in"}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {demoMode ? (
            <div className="mt-6 border-t border-stone-800 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Demo Sample-Data Role Entry
                </span>
                <code className="rounded bg-stone-800/80 px-1.5 py-0.5 text-[10px] text-slate-400">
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
                  className="flex items-center justify-between rounded-lg border border-stone-800 bg-[#0C0A09] px-3 py-2 text-left text-xs font-medium text-slate-200 hover:border-[#F97316]/50 hover:bg-orange-950/45"
                >
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#FACC15]" />
                    <span>
                      <strong>Inspector</strong> — Upload inspections &amp; verify grades
                    </span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemo("planner")}
                  className="flex items-center justify-between rounded-lg border border-stone-800 bg-[#0C0A09] px-3 py-2 text-left text-xs font-medium text-slate-200 hover:border-amber-500/35 hover:bg-amber-950/45"
                >
                  <span className="flex items-center gap-2">
                    <Wrench className="h-4 w-4 text-amber-600" />
                    <span>
                      <strong>Planner</strong> — Maintenance priority &amp; work orders
                    </span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemo("admin")}
                  className="flex items-center justify-between rounded-lg border border-stone-800 bg-[#0C0A09] px-3 py-2 text-left text-xs font-medium text-slate-200 hover:border-slate-400 hover:bg-stone-800/80"
                >
                  <span className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-slate-300" />
                    <span>
                      <strong>Administrator</strong> — Users, models &amp; settings
                    </span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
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
              className="w-full rounded-lg border border-stone-700 px-3 py-2 text-xs"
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
