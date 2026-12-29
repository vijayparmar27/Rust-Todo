"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { AlertBanner } from "@/components/AlertBanner";
import { AuthGuard } from "@/components/AuthGuard";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { AdminShell } from "@/components/admin/AdminShell";
import { AvatarCircle } from "@/components/admin/AvatarCircle";
import { MiniBarChart } from "@/components/admin/MiniBarChart";
import { useAuth } from "@/context/AuthContext";
import { ApiError } from "@/lib/api/client";
import { listAllTasks } from "@/lib/api/tasks";
import { listUsers } from "@/lib/api/users";
import { hasPermission } from "@/lib/permissions";
import type { TaskDetail, TeamMember } from "@/types/api";

const HIGHLIGHTS = [
  {
    eyebrow: "REDIS CACHE",
    title: "Per-User Cache-Aside Active",
    body: "GET /tasks/view-my-tasks caches per user and auto-invalidates on assign & update.",
  },
  {
    eyebrow: "SECURITY & 2FA",
    title: "Atomic Single-Use Verification",
    body: "Argon2id-hashed 6-digit OTPs with 5-min expiry and race-safe SQL consumption.",
  },
  {
    eyebrow: "ROLE ACCESS",
    title: "Strict Admin / Staff RBAC",
    body: "Staff requests to create, assign, or update tasks are blocked with 403 Forbidden.",
  },
];

function HeroIllustration() {
  return (
    <svg
      width="220"
      height="148"
      viewBox="0 0 220 148"
      fill="none"
      aria-hidden="true"
      className="hidden shrink-0 sm:block"
    >
      <rect x="26" y="18" width="168" height="112" rx="16" fill="#ffffff" fillOpacity="0.96" />
      <rect x="26" y="18" width="46" height="112" rx="16" fill="#00a76f" />
      <rect x="56" y="18" width="16" height="112" fill="#00a76f" />
      <circle cx="49" cy="48" r="9" fill="#ffffff" fillOpacity="0.28" />
      <path d="M45 48l3 3 5-6" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="49" cy="76" r="9" fill="#ffffff" fillOpacity="0.28" />
      <path d="M45 76l3 3 5-6" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="49" cy="104" r="9" fill="#ffffff" fillOpacity="0.2" />
      <rect x="86" y="36" width="66" height="10" rx="5" fill="#e2e8f0" />
      <rect x="86" y="54" width="90" height="8" rx="4" fill="#f1f5f9" />
      <rect x="86" y="76" width="92" height="38" rx="10" fill="#f8fafc" stroke="#e2e8f0" />
      <rect x="98" y="96" width="10" height="12" rx="3" fill="#00a76f" />
      <rect x="114" y="88" width="10" height="20" rx="3" fill="#00b8d9" />
      <rect x="130" y="93" width="10" height="15" rx="3" fill="#00a76f" />
      <rect x="146" y="83" width="10" height="25" rx="3" fill="#007867" />
      <rect x="162" y="90" width="10" height="18" rx="3" fill="#22c55e" />
      <path d="M12 24l18-8-8 18-3-7-7-3z" fill="#22c55e" />
      <circle cx="204" cy="34" r="8" fill="#00b8d9" fillOpacity="0.7" />
    </svg>
  );
}

function AdminDashboardContent() {
  const { token, user } = useAuth();
  const [tasks, setTasks] = useState<TaskDetail[]>([]);
  const [users, setUsers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);

  const canReadTasks = hasPermission(user, "tasks", "read");
  const canWriteTasks = hasPermission(user, "tasks", "write");
  const canReadUsers = hasPermission(user, "users", "read");
  const canReadRoles = hasPermission(user, "roles", "read");

  useEffect(() => {
    if (!token) return;
    let active = true;
    const tasksPromise = canReadTasks
      ? listAllTasks(token)
      : Promise.resolve({ tasks: [] as TaskDetail[], total: 0 });
    const usersPromise = canReadUsers
      ? listUsers(token)
      : Promise.resolve({ users: [] as TeamMember[] });

    Promise.all([tasksPromise, usersPromise])
      .then(([tasksRes, usersRes]) => {
        if (!active) return;
        setTasks(tasksRes.tasks);
        setUsers(usersRes.users);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError ? err.message : "Failed to load dashboard data."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, canReadTasks, canReadUsers]);

  const stats = useMemo(() => {
    const total = tasks.length;
    const assigned = tasks.filter((t) => t.assigned_to_id !== null).length;
    const unassigned = total - assigned;
    const todo = tasks.filter((t) => t.status === "todo").length;
    const inProgress = tasks.filter((t) => t.status === "in_progress").length;
    const done = tasks.filter((t) => t.status === "done").length;
    const high = tasks.filter((t) => t.priority === "high").length;
    const medium = tasks.filter((t) => t.priority === "medium").length;
    const low = tasks.filter((t) => t.priority === "low").length;

    const assignedPct = total > 0 ? Math.round((assigned / total) * 100) : 0;
    const donePct = total > 0 ? Math.round((done / total) * 100) : 0;
    const unassignedPct = total > 0 ? Math.round((unassigned / total) * 100) : 0;

    return {
      total,
      assigned,
      unassigned,
      todo,
      inProgress,
      done,
      high,
      medium,
      low,
      assignedPct,
      donePct,
      unassignedPct,
    };
  }, [tasks]);

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const todoLen = stats.total ? (stats.todo / stats.total) * circumference : 0;
  const progLen = stats.total
    ? (stats.inProgress / stats.total) * circumference
    : 0;
  const doneLen = stats.total ? (stats.done / stats.total) * circumference : 0;

  const slide = HIGHLIGHTS[slideIdx];

  return (
    <div className="space-y-6">
      {error ? (
        <AlertBanner
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      {/* Top Row: Hero Banner + Featured Highlights Card */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#141a21] via-[#102523] to-[#0a2f29] p-6 text-white shadow-sm sm:p-8 xl:col-span-8">
          <div className="relative z-10 flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
            <div className="max-w-md">
              <h1 className="text-2xl font-bold leading-tight tracking-tight sm:text-[28px]">
                Welcome back 👋
                <br />
                {user?.full_name || "Administrator"}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                {loading
                  ? "Loading live PostgreSQL task metrics..."
                  : canReadTasks && canReadUsers
                    ? `${stats.total} task${stats.total === 1 ? "" : "s"} tracked across ${users.length} user${users.length === 1 ? "" : "s"}. ${stats.assigned} assigned and ${stats.unassigned} awaiting assignment.`
                    : canReadTasks
                      ? `${stats.total} task${stats.total === 1 ? "" : "s"} tracked. ${stats.assigned} assigned and ${stats.unassigned} awaiting assignment.`
                      : canReadUsers
                        ? `Managing ${users.length} team member${users.length === 1 ? "" : "s"} based on your role permissions.`
                        : "Use the sidebar to open the modules enabled for your role."}
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                {canReadTasks ? (
                  <Link
                    href="/admin/tasks"
                    className="inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-[#00a76f] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#008e5f]"
                  >
                    Go to list
                  </Link>
                ) : null}
                {canReadTasks && canWriteTasks ? (
                  <Link
                    href="/admin/tasks?new=1"
                    className="inline-flex items-center justify-center whitespace-nowrap rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/20"
                  >
                    + New task
                  </Link>
                ) : null}
                {canReadUsers ? (
                  <Link
                    href="/admin/users"
                    className="inline-flex items-center justify-center whitespace-nowrap rounded-lg px-2 py-2 text-sm font-medium text-teal-200 transition hover:text-white"
                  >
                    Manage team →
                  </Link>
                ) : null}
                {canReadRoles ? (
                  <Link
                    href="/admin/roles"
                    className="inline-flex items-center justify-center whitespace-nowrap rounded-lg px-2 py-2 text-sm font-medium text-teal-200 transition hover:text-white"
                  >
                    Manage roles →
                  </Link>
                ) : null}
                {!canReadTasks && !canReadUsers && !canReadRoles ? (
                  <Link
                    href="/tasks"
                    className="inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-[#00a76f] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#008e5f]"
                  >
                    My Tasks
                  </Link>
                ) : null}
              </div>
            </div>
            <HeroIllustration />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-16 h-60 w-60 rounded-full bg-[#00a76f]/20 blur-3xl"
          />
        </section>

        <section className="relative flex min-h-[220px] flex-col justify-between overflow-hidden rounded-2xl bg-[radial-gradient(circle_at_20%_20%,#0d9488_0%,transparent_45%),radial-gradient(circle_at_85%_15%,#e11d48_0%,transparent_40%),radial-gradient(circle_at_50%_90%,#1d4ed8_0%,transparent_55%),linear-gradient(135deg,#090d16_0%,#111827_100%)] p-6 text-white shadow-sm xl:col-span-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {HIGHLIGHTS.map((item, idx) => (
                <button
                  key={item.eyebrow}
                  type="button"
                  aria-label={`Show slide ${idx + 1}`}
                  onClick={() => setSlideIdx(idx)}
                  className={`h-2 rounded-full transition-all ${
                    idx === slideIdx
                      ? "w-5 bg-[#00d68f]"
                      : "w-2 bg-white/40 hover:bg-white/70"
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous highlight"
                onClick={() =>
                  setSlideIdx((i) => (i - 1 + HIGHLIGHTS.length) % HIGHLIGHTS.length)
                }
                className="rounded-full p-1 text-white/80 transition hover:bg-white/15 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next highlight"
                onClick={() => setSlideIdx((i) => (i + 1) % HIGHLIGHTS.length)}
                className="rounded-full p-1 text-white/80 transition hover:bg-white/15 hover:text-white"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="mt-12">
            <p className="text-[11px] font-bold uppercase tracking-widest text-[#5eead4]">
              {slide.eyebrow}
            </p>
            <h2 className="mt-1.5 text-lg font-bold leading-snug">
              {slide.title}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-white/75">
              {slide.body}
            </p>
          </div>
        </section>
      </div>

      {/* 3 KPI Sparkline Cards */}
      {canReadTasks ? (
      <>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3 sm:gap-6">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_4px_20px_rgba(145,158,171,0.08)]">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#1c252e]">Total tasks</p>
              <p className="mt-2.5 text-3xl font-bold tracking-tight text-[#1c252e]">
                {loading ? "—" : stats.total}
              </p>
            </div>
            <MiniBarChart
              values={[
                stats.todo + 1,
                stats.high + 1,
                stats.medium + 2,
                stats.assigned + 2,
                stats.total + 1,
                stats.inProgress + 1,
                stats.low + 1,
              ]}
              color="#00a76f"
            />
          </div>
          <div className="mt-3 flex items-center gap-1.5 text-xs">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-[#00a76f]">
              <TrendingUp className="h-3 w-3" aria-hidden="true" />
            </span>
            <span className="font-semibold text-[#1c252e]">{stats.donePct}%</span>
            <span className="text-[#637381]">completed</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_4px_20px_rgba(145,158,171,0.08)]">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#1c252e]">
                Assigned tasks
              </p>
              <p className="mt-2.5 text-3xl font-bold tracking-tight text-[#1c252e]">
                {loading ? "—" : stats.assigned}
              </p>
            </div>
            <MiniBarChart
              values={[
                1,
                stats.assigned,
                stats.high + 1,
                stats.medium + 1,
                stats.assigned + 1,
                stats.done + 1,
                2,
              ]}
              color="#00b8d9"
            />
          </div>
          <div className="mt-3 flex items-center gap-1.5 text-xs">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-100 text-[#00b8d9]">
              <TrendingUp className="h-3 w-3" aria-hidden="true" />
            </span>
            <span className="font-semibold text-[#1c252e]">
              {stats.assignedPct}%
            </span>
            <span className="text-[#637381]">of all tasks</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_4px_20px_rgba(145,158,171,0.08)]">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#1c252e]">Unassigned</p>
              <p className="mt-2.5 text-3xl font-bold tracking-tight text-[#1c252e]">
                {loading ? "—" : stats.unassigned}
              </p>
            </div>
            <MiniBarChart
              values={[
                stats.unassigned + 1,
                2,
                stats.low + 1,
                1,
                stats.unassigned + 2,
                stats.todo + 1,
                1,
              ]}
              color="#ff5630"
            />
          </div>
          <div className="mt-3 flex items-center gap-1.5 text-xs">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-rose-100 text-[#ff5630]">
              <TrendingDown className="h-3 w-3" aria-hidden="true" />
            </span>
            <span className="font-semibold text-[#1c252e]">
              {stats.unassignedPct}%
            </span>
            <span className="text-[#637381]">awaiting assignee</span>
          </div>
        </div>
      </div>

      {/* Bottom Row: Status Donut Breakdown + Recent Tasks */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_4px_20px_rgba(145,158,171,0.08)] lg:col-span-5">
          <h2 className="text-base font-bold text-[#1c252e]">Task status</h2>
          <p className="mt-0.5 text-xs text-[#637381]">
            Live breakdown from PostgreSQL
          </p>

          <div className="mt-6 flex items-center justify-center">
            <div className="relative flex h-40 w-40 items-center justify-center">
              <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke="#f4f6f8"
                  strokeWidth="16"
                />
                {stats.total > 0 ? (
                  <>
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke="#94a3b8"
                      strokeWidth="16"
                      strokeDasharray={`${todoLen} ${circumference}`}
                    />
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke="#ffab00"
                      strokeWidth="16"
                      strokeDasharray={`${progLen} ${circumference}`}
                      strokeDashoffset={-todoLen}
                    />
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke="#00a76f"
                      strokeWidth="16"
                      strokeDasharray={`${doneLen} ${circumference}`}
                      strokeDashoffset={-(todoLen + progLen)}
                    />
                  </>
                ) : null}
              </svg>
              <div className="absolute text-center">
                <p className="text-[11px] font-semibold uppercase text-[#919eab]">
                  Total
                </p>
                <p className="text-2xl font-bold text-[#1c252e]">{stats.total}</p>
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-3 gap-2 border-t border-slate-100 pt-4 text-center text-xs">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[#637381]">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
                To Do
              </span>
              <p className="mt-1 text-base font-bold text-[#1c252e]">{stats.todo}</p>
            </div>
            <div>
              <span className="inline-flex items-center gap-1.5 text-[#637381]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#ffab00]" />
                Active
              </span>
              <p className="mt-1 text-base font-bold text-[#1c252e]">
                {stats.inProgress}
              </p>
            </div>
            <div>
              <span className="inline-flex items-center gap-1.5 text-[#637381]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#00a76f]" />
                Done
              </span>
              <p className="mt-1 text-base font-bold text-[#1c252e]">{stats.done}</p>
            </div>
          </div>
        </section>

        <section className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_4px_20px_rgba(145,158,171,0.08)] lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#1c252e]">Recent tasks</h2>
              <p className="mt-0.5 text-xs text-[#637381]">
                Click through to filter, edit, or bulk assign
              </p>
            </div>
            <Link
              href="/admin/tasks"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#00a76f] transition hover:text-[#007867]"
            >
              <span>View all</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {loading ? (
            <LoadingSpinner label="Loading tasks..." />
          ) : tasks.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#637381]">
              No tasks created yet.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-dashed divide-slate-200/80">
              {tasks.slice(0, 5).map((task) => (
                <li
                  key={task.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <AvatarCircle label={task.title} size="md" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#1c252e]">
                        {task.title}
                      </p>
                      <p className="truncate text-xs text-[#637381]">
                        {task.assigned_to ?? "Unassigned"}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold capitalize ${
                      task.priority === "high"
                        ? "bg-rose-100 text-rose-700"
                        : task.priority === "medium"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-sky-100 text-sky-800"
                    }`}
                  >
                    {task.priority}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      </>
      ) : null}
    </div>
  );
}

export default function AdminDashboardPage() {
  return (
    <AuthGuard requiredRole="admin">
      <AdminShell>
        <AdminDashboardContent />
      </AdminShell>
    </AuthGuard>
  );
}
