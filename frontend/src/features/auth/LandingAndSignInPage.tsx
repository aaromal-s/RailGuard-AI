import React, { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Check, Eye, EyeOff, Lock } from "lucide-react";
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
    <div className="grid min-h-screen w-full bg-[#0C0A09] text-[#F8FAFC] lg:grid-cols-12">
      {/* Left Split: Full-Screen Indian Railways Broad Gauge Hero + AI Track OK HUD */}
      <div className="relative flex min-h-[420px] flex-col justify-between overflow-hidden bg-[#0C0A09] p-8 text-white sm:p-12 lg:col-span-7 lg:min-h-screen">
        <img
          src="/railway-hero.jpg"
          alt="Indian Railways Broad Gauge track corridor with WAP-7 locomotive"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0C0A09]/92 via-[#0C0A09]/15 to-[#0C0A09]/45"
        />

        {/* Top-Left Brand Lockup */}
        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F97316] shadow-lg shadow-orange-950/50">
              <svg
                viewBox="0 0 24 24"
                className="h-6 w-6 text-white"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M7 20 10 4" />
                <path d="M17 20 14 4" />
                <path d="M7.5 16h9" />
                <path d="M8.5 11.5h7" />
                <path d="M9.5 7h5" />
              </svg>
            </div>
            <div className="text-2xl font-bold tracking-tight text-white drop-shadow">
              RailGuard <span className="text-[#F97316]">AI</span>
            </div>
          </div>

          <span className="hidden rounded-full border border-white/20 bg-[#0C0A09]/65 px-3 py-1 font-mono text-[11px] font-medium text-slate-200 backdrop-blur-md sm:inline-flex">
            Indian Railways · 1676 mm Broad Gauge
          </span>
        </div>

        {/* Glowing Cyan AI Detection Bounding Box Overlay over Trackbed */}
        <div
          aria-hidden="true"
          className="pointer-events-none relative z-10 my-auto hidden py-6 sm:block"
        >
          <div className="relative mx-auto h-44 w-[82%] max-w-xl rounded-sm border-2 border-cyan-300/95 bg-cyan-400/10 shadow-[0_0_28px_rgba(34,211,238,0.55),inset_0_0_24px_rgba(34,211,238,0.2)]">
            {/* Corner Reticle Accents */}
            <span className="absolute -left-1 -top-1 h-3 w-3 border-l-2 border-t-2 border-white" />
            <span className="absolute -right-1 -top-1 h-3 w-3 border-r-2 border-t-2 border-white" />
            <span className="absolute -bottom-1 -left-1 h-3 w-3 border-b-2 border-l-2 border-white" />
            <span className="absolute -bottom-1 -right-1 h-3 w-3 border-b-2 border-r-2 border-white" />

            {/* Subtle animated horizontal inspection scan line */}
            <div className="animate-scanline-y absolute inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-cyan-300/80 to-transparent" />

            {/* Emerald "Track OK" Detection Tag */}
            <div className="absolute -top-4 right-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1 text-sm font-bold text-white shadow-lg shadow-emerald-950/60">
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white text-emerald-600">
                <Check className="h-3 w-3 stroke-[3]" />
              </span>
              <span>Track OK</span>
            </div>

            <div className="absolute bottom-2 left-3 rounded bg-[#0C0A09]/75 px-2 py-0.5 font-mono text-[10px] text-cyan-200 backdrop-blur-sm">
              PSC Sleeper + ERC Clip Geometry Scan · Nominal
            </div>
          </div>
        </div>

        {/* Bottom-Left Headline & Subtitle */}
        <div className="relative z-10 max-w-lg pt-4">
          <h1 className="text-3xl font-bold leading-[1.12] tracking-tight text-white drop-shadow sm:text-4xl">
            Intelligent Railway Track Monitoring &amp; Maintenance
          </h1>
          <p className="mt-3 text-sm font-normal text-slate-200 sm:text-base">
            Review inspections, forecasts, and maintenance priorities.
          </p>
        </div>
      </div>

      {/* Right Split: Full-Height Dark Volcanic Charcoal & Liquid Glass Sign-In Panel */}
      <div className="relative flex flex-col justify-center overflow-hidden border-l border-stone-800/80 bg-[#0C0A09] px-8 py-12 text-[#F8FAFC] sm:px-14 lg:col-span-5 lg:min-h-screen">
        <div
          aria-hidden="true"
          className="animate-float-orb pointer-events-none -right-16 -top-12 absolute h-64 w-64 rounded-full bg-[#F97316]/16 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="animate-float-orb pointer-events-none -bottom-16 -left-16 absolute h-64 w-64 rounded-full bg-[#FACC15]/10 blur-3xl [animation-delay:-3s]"
        />

        <div className="liquid-glass relative z-10 mx-auto w-full max-w-sm rounded-2xl border border-stone-800/90 border-t-2 border-t-[#F97316] p-7 shadow-2xl">
          <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-stone-700/80 bg-[#14110F] text-[#FACC15]">
            <Lock className="h-5 w-5 stroke-[1.8]" />
          </div>

          <h2 className="text-2xl font-bold tracking-tight text-[#F8FAFC] sm:text-[1.65rem]">
            Sign in to RailGuard AI
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Access track geometry telemetry, Vision AI &amp; work orders.
          </p>

          {error ? (
            <div className="mt-4 rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs font-medium text-red-300">
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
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
                placeholder="name@example.com"
                className="mt-1.5 w-full rounded-lg border border-stone-700/90 bg-[#14110F] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 transition focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-[#F97316]/25"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300" htmlFor="login-password">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-stone-700/90 bg-[#14110F] py-2.5 pl-3.5 pr-10 text-sm text-[#F8FAFC] placeholder:text-slate-500 transition focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-[#F97316]/25"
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
              <div className="mt-1.5 flex justify-end">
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
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center rounded-lg bg-gradient-to-r from-[#F97316] to-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-950/40 transition hover:brightness-110 disabled:opacity-60"
              >
                {submitting ? "Signing in..." : "Sign in"}
              </button>

              {demoMode ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemo("inspector")}
                  className="flex w-full items-center justify-center rounded-lg border border-stone-700 bg-[#14110F] px-4 py-2.5 text-sm font-semibold text-[#FACC15] transition hover:border-[#F97316]/60 hover:bg-orange-950/35 disabled:opacity-60"
                >
                  Open demo workspace
                </button>
              ) : null}
            </div>
          </form>

          {demoMode ? (
            <div className="mt-6 border-t border-stone-800/80 pt-4 text-center">
              <p className="text-[11px] text-slate-400">
                Demo uses simulated inspection data.
              </p>
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemo("inspector")}
                  className="rounded-md border border-stone-800 bg-[#14110F] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-[#F97316]/60 hover:text-[#FACC15]"
                >
                  Inspector
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemo("planner")}
                  className="rounded-md border border-stone-800 bg-[#14110F] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-[#F97316]/60 hover:text-[#FACC15]"
                >
                  Planner
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemo("admin")}
                  className="rounded-md border border-stone-800 bg-[#14110F] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-[#F97316]/60 hover:text-[#FACC15]"
                >
                  Administrator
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
