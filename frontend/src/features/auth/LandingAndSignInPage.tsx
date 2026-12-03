import React, { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Eye, EyeOff, Lock } from "lucide-react";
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
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0C0A09] p-4 sm:p-8">
      {/* Subtle Volcanic Amber backdrop glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(249,115,22,0.14),transparent_65%)]"
      />

      {/* Centered Split Login Card */}
      <div className="animate-fade-up relative z-10 grid w-full max-w-5xl overflow-hidden rounded-2xl border border-stone-800/90 bg-white shadow-2xl lg:min-h-[600px] lg:grid-cols-12">
        {/* Left Split: Golden-Hour Railway Photography & Clean Typography */}
        <div className="relative flex min-h-[300px] flex-col justify-between overflow-hidden bg-[#120F0D] p-8 text-white sm:p-10 lg:col-span-7">
          <img
            src="/railway-hero.jpg"
            alt="Railway track corridor at sunrise"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#0C0A09]/92 via-[#0C0A09]/25 to-[#0C0A09]/40"
          />

          {/* Top-Left Brand Lockup */}
          <div className="relative z-10 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F97316] shadow-lg shadow-orange-950/50">
              <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7 20 10 4" />
                <path d="M17 20 14 4" />
                <path d="M7.5 16h9" />
                <path d="M8.5 11.5h7" />
                <path d="M9.5 7h5" />
              </svg>
            </div>
            <div className="text-xl font-bold tracking-tight text-white">
              RailGuard <span className="text-[#F97316]">AI</span>
            </div>
          </div>

          {/* Bottom-Left Headline & Subtitle */}
          <div className="relative z-10 mt-auto max-w-md pt-24">
            <h1 className="text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-[2.15rem]">
              Intelligent Railway Track Monitoring &amp; Maintenance
            </h1>
            <p className="mt-3 text-sm font-normal text-slate-200">
              Review inspections, forecasts, and maintenance priorities.
            </p>
          </div>
        </div>

        {/* Right Split: Crisp Minimalist Light Sign-In Panel */}
        <div className="flex flex-col justify-center bg-white px-7 py-10 text-slate-900 sm:px-11 lg:col-span-5">
          <div className="mx-auto w-full max-w-sm">
            <div className="mb-4 text-slate-900">
              <Lock className="h-8 w-8 stroke-[1.6]" />
            </div>

            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              Sign in to RailGuard AI
            </h2>

            {error ? (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {error}
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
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
                  placeholder="name@example.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-[#F97316]/20"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700" htmlFor="login-password">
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
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-3.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-[#F97316]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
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
                    className="text-xs font-medium text-[#EA580C] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center rounded-lg bg-[#F97316] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#EA580C] disabled:opacity-60"
                >
                  {submitting ? "Signing in..." : "Sign in"}
                </button>

                {demoMode ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDemo("inspector")}
                    className="flex w-full items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#EA580C] transition hover:bg-orange-50/60 disabled:opacity-60"
                  >
                    Open demo workspace
                  </button>
                ) : null}
              </div>
            </form>

            {demoMode ? (
              <div className="mt-5 text-center">
                <p className="text-[11px] text-slate-400">
                  Demo uses simulated inspection data.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDemo("inspector")}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-[#F97316]/50 hover:text-[#EA580C]"
                  >
                    Inspector
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDemo("planner")}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-[#F97316]/50 hover:text-[#EA580C]"
                  >
                    Planner
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDemo("admin")}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-[#F97316]/50 hover:text-[#EA580C]"
                  >
                    Administrator
                  </button>
                </div>
              </div>
            ) : null}
          </div>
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
