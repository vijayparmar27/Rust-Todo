"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CheckSquare,
  ExternalLink,
  Gauge,
  LayoutList,
  ListTodo,
  LogOut,
  Shield,
  Users,
} from "lucide-react";
import { RoleBadge } from "@/components/RoleBadge";
import { UserAvatar } from "@/components/UserAvatar";
import { useAuth } from "@/context/AuthContext";
import { API_BASE_URL, DEV_HELPERS_ENABLED } from "@/lib/config";
import { hasAnyAdminPermission, hasPermission } from "@/lib/permissions";

export function AppHeader() {
  const { user, clearSession } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const showAdmin = hasAnyAdminPermission(user);
  const canReadTasks = hasPermission(user, "tasks", "read");
  const canReadUsers = hasPermission(user, "users", "read");
  const canReadRoles = hasPermission(user, "roles", "read");

  const handleLogout = () => {
    clearSession();
    router.push("/login");
  };

  const linkClass = (active: boolean) =>
    `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${
      active
        ? "bg-white text-[#007867] shadow-[0_1px_2px_rgba(28,37,46,0.08)]"
        : "text-[#637381] hover:text-[#1c252e]"
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/75 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-6">
          <Link
            href={user ? (showAdmin ? "/admin" : "/tasks") : "/login"}
            className="flex shrink-0 items-center gap-2.5 text-base font-bold tracking-tight text-[#1c252e]"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1c252e] to-[#00a76f] text-white shadow-sm">
              <CheckSquare className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="whitespace-nowrap">TaskFlow</span>
          </Link>

          {user ? (
            <nav
              aria-label="Primary navigation"
              className="hidden shrink-0 items-center gap-1 rounded-xl bg-[#f4f6f8] p-1 md:flex"
            >
              {showAdmin ? (
                <>
                  <Link href="/admin" className={linkClass(pathname === "/admin")}>
                    <Gauge className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Dashboard</span>
                  </Link>
                  {canReadTasks ? (
                    <Link
                      href="/admin/tasks"
                      className={linkClass(pathname === "/admin/tasks")}
                    >
                      <LayoutList className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Tasks</span>
                    </Link>
                  ) : null}
                  {canReadUsers ? (
                    <Link
                      href="/admin/users"
                      className={linkClass(pathname === "/admin/users")}
                    >
                      <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Users</span>
                    </Link>
                  ) : null}
                  {canReadRoles ? (
                    <Link
                      href="/admin/roles"
                      className={linkClass(pathname === "/admin/roles")}
                    >
                      <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Roles</span>
                    </Link>
                  ) : null}
                </>
              ) : null}
              <Link href="/tasks" className={linkClass(pathname === "/tasks")}>
                <ListTodo className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>My Tasks</span>
              </Link>
            </nav>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {DEV_HELPERS_ENABLED ? (
            <a
              href={`${API_BASE_URL}/swagger-ui/`}
              target="_blank"
              rel="noreferrer"
              className="hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#637381] transition hover:bg-[#f4f6f8] hover:text-[#1c252e] lg:inline-flex"
            >
              <span>API Docs</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ) : null}

          {user ? (
            <>
              <div className="hidden items-center gap-2.5 rounded-full border border-slate-200/80 bg-white px-2.5 py-1 shadow-2xs sm:flex">
                <UserAvatar name={user.full_name} seed={user.email} size="sm" />
                <div className="hidden leading-tight xl:block">
                  <p className="max-w-[140px] truncate text-xs font-semibold text-[#1c252e]">
                    {user.full_name}
                  </p>
                  <p className="max-w-[140px] truncate text-[11px] text-[#637381]">
                    {user.email}
                  </p>
                </div>
                <RoleBadge role={user.role} />
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1c252e] shadow-2xs transition hover:bg-[#f4f6f8] sm:text-sm"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </>
          ) : (
            <Link
              href="/login"
              className="shrink-0 whitespace-nowrap rounded-lg bg-[#1c252e] px-3.5 py-1.5 text-sm font-semibold text-white transition hover:bg-[#00a76f]"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
