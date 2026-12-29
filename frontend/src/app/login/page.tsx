"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from "lucide-react";
import { AlertBanner } from "@/components/AlertBanner";
import { DevEmailCodeHelper } from "@/components/DevEmailCodeHelper";
import { useAuth } from "@/context/AuthContext";
import { hasAnyAdminPermission } from "@/lib/permissions";
import { seedDemoUsers, startLogin, verifyTwoFactor } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { DEV_HELPERS_ENABLED } from "@/lib/config";

type AuthStep = "credentials" | "verify_2fa";

export default function LoginPage() {
  const router = useRouter();
  const { user, token, isHydrated, setSession } = useAuth();

  const [step, setStep] = useState<AuthStep>("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [expiresInSeconds, setExpiresInSeconds] = useState<number>(300);
  const [code, setCode] = useState("");

  const [loading, setLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (isHydrated && token && user) {
      router.replace(hasAnyAdminPermission(user) ? "/admin" : "/tasks");
    }
  }, [isHydrated, token, user, router]);

  const handleSeed = async () => {
    setSeeding(true);
    setError(null);
    setNotice(null);
    try {
      const res = await seedDemoUsers();
      const summary = res.users
        .map(
          (u) =>
            `${u.email} (${u.role}${u.created ? ", created" : ", existing"})`
        )
        .join(" • ");
      setNotice(`Seed complete: ${summary}`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to seed demo users."
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleCredentialsSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || !password) {
      setError("Please enter both email and password.");
      return;
    }

    setLoading(true);
    try {
      const res = await startLogin({ email: email.trim(), password });
      setChallengeId(res.login_challenge_id);
      setExpiresInSeconds(res.expires_in_seconds);
      setCode("");
      setStep("verify_2fa");
      setNotice(
        `Step 1 complete — 2FA challenge created (NO JWT issued yet). Code expires in ${Math.round(
          res.expires_in_seconds / 60
        )} minutes.`
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Login request failed."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifySubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!challengeId) return;

    const trimmedCode = code.trim();
    if (!/^\d{6}$/.test(trimmedCode)) {
      setError("Please enter the 6-digit numeric verification code.");
      return;
    }

    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await verifyTwoFactor({
        login_challenge_id: challengeId,
        code: trimmedCode,
      });
      setSession(res.access_token, res.user);
      router.replace(hasAnyAdminPermission(res.user) ? "/admin" : "/tasks");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "2FA verification failed."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setStep("credentials");
    setChallengeId(null);
    setCode("");
    setError(null);
    setNotice(null);
  };

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-1 items-center gap-8 py-4 lg:grid-cols-12 lg:py-8">
      <section className="hidden rounded-3xl bg-gradient-to-br from-[#141a21] via-[#1c252e] to-[#004b50] p-9 text-white shadow-xl lg:col-span-6 lg:block">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-[#5be49b] ring-1 ring-inset ring-white/15">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Protected by 2FA &amp; Live RBAC</span>
        </span>

        <h1 className="mt-6 text-3xl font-bold leading-tight tracking-tight">
          Assign tasks and manage your team with confidence.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-300">
          TaskFlow pairs a Rust Axum API, PostgreSQL role-based access control,
          and per-user Redis caching with a clean Next.js workspace.
        </p>

        <ul className="mt-8 space-y-4">
          <li className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300 ring-1 ring-inset ring-indigo-400/30">
              <Lock className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-white">
                Two-Step Argon2id Verification
              </p>
              <p className="text-xs text-slate-300/90">
                JWTs are issued only after consuming a single-use 6-digit email
                challenge.
              </p>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-violet-500/20 text-violet-300 ring-1 ring-inset ring-violet-400/30">
              <Users className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-white">
                Dynamic Team &amp; Role Assignment
              </p>
              <p className="text-xs text-slate-300/90">
                Admins onboard members and promote or demote roles in real time.
              </p>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 ring-1 ring-inset ring-emerald-400/30">
              <Zap className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-white">
                Per-User Redis Cache Invalidation
              </p>
              <p className="text-xs text-slate-300/90">
                Every task assignment, edit, or role change evicts affected
                cache keys immediately.
              </p>
            </div>
          </li>
        </ul>
      </section>

      <section className="mx-auto flex w-full max-w-md flex-col gap-4 lg:col-span-6">
        <div className="app-surface rounded-3xl p-6 sm:p-8">
          <div className="mb-6">
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#1c252e] to-[#00a76f] text-white shadow-sm">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              {step === "credentials"
                ? "Sign in to TaskFlow"
                : "Verify 2FA Code"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {step === "credentials"
                ? "Enter your account credentials to receive a 6-digit verification code."
                : `Enter the single-use code sent to ${email} (valid ${Math.round(
                    expiresInSeconds / 60
                  )} min).`}
            </p>
          </div>

          <div className="mb-5 flex items-center gap-2 text-xs font-semibold">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${
                step === "credentials"
                  ? "bg-[#1c252e] text-white"
                  : "bg-emerald-50 text-[#007867] ring-1 ring-inset ring-emerald-200"
              }`}
            >
              {step === "verify_2fa" ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : null}
              <span>1. Credentials</span>
            </span>
            <span className="h-px flex-1 bg-slate-200" />
            <span
              className={`rounded-full px-2.5 py-1 ${
                step === "verify_2fa"
                  ? "bg-[#1c252e] text-white"
                  : "bg-slate-100 text-slate-500"
              }`}
            >
              2. Email 2FA
            </span>
          </div>

          {error ? (
            <div className="mb-4">
              <AlertBanner
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            </div>
          ) : null}

          {notice ? (
            <div className="mb-4">
              <AlertBanner
                variant="info"
                message={notice}
                onDismiss={() => setNotice(null)}
              />
            </div>
          ) : null}

          {step === "credentials" ? (
            <form onSubmit={handleCredentialsSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-sm font-medium text-slate-700"
                >
                  Email address
                </label>
                <div className="relative mt-1.5">
                  <Mail
                    className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-medium text-slate-700"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <Lock
                    className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-9 pr-10 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-2.5 text-slate-400 transition hover:text-slate-700"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1c252e] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#00a76f] disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>{loading ? "Starting login..." : "Continue to 2FA"}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifySubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="otp-code"
                  className="block text-sm font-medium text-slate-700"
                >
                  6-digit verification code
                </label>
                <input
                  id="otp-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  required
                  value={code}
                  onChange={(e) =>
                    setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="000000"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50/40 px-3 py-3 text-center font-mono text-2xl font-bold tracking-[0.25em] text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100 sm:tracking-[0.45em]"
                />
              </div>

              {DEV_HELPERS_ENABLED ? (
                <DevEmailCodeHelper email={email} onCodeFetched={setCode} />
              ) : null}

              <button
                type="submit"
                disabled={loading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1c252e] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#00a76f] disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>{loading ? "Verifying..." : "Verify & Sign In"}</span>
              </button>

              <button
                type="button"
                onClick={handleReset}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Start over with different account</span>
              </button>
            </form>
          )}
        </div>

        {DEV_HELPERS_ENABLED ? (
          <div className="app-surface rounded-2xl p-4 text-xs text-slate-600">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Sparkles
                  className="h-3.5 w-3.5 text-indigo-600"
                  aria-hidden="true"
                />
                Local Assessment Helpers
              </span>
              <button
                type="button"
                onClick={handleSeed}
                disabled={seeding}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
              >
                {seeding ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                Seed Demo Users
              </button>
            </div>
            <p className="mt-2 leading-relaxed text-slate-500">
              Seeds{" "}
              <code className="font-mono text-slate-700">
                admin@example.com
              </code>{" "}
              and{" "}
              <code className="font-mono text-slate-700">
                jamesbond@example.com
              </code>{" "}
              via idempotent <code className="font-mono">POST /seed/users</code>.
            </p>
          </div>
        ) : null}
      </section>
    </div>
  );
}
