"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Gauge,
  LayoutList,
  LogOut,
  Menu,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  TerminalSquare,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { API_BASE_URL, DEV_HELPERS_ENABLED } from "@/lib/config";
import { hasPermission } from "@/lib/permissions";
import { AvatarCircle } from "@/components/admin/AvatarCircle";

function BrandMark() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M5 23L10.5 9.5C11.1 8 13.2 8 13.8 9.5L16.2 15.6L19.4 9.2C20.2 7.6 22.6 7.8 23.1 9.5L26.5 23"
        stroke="#00a76f"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="27" cy="23.5" r="2.2" fill="#00d68f" />
    </svg>
  );
}

interface AdminShellProps {
  children: ReactNode;
}

export function AdminShell({ children }: AdminShellProps) {
  const { user, clearSession } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const isDashboard = pathname === "/admin";
  const isMyTasks = pathname === "/tasks";
  const isTasksList = pathname === "/admin/tasks";
  const isUsersList = pathname === "/admin/users";
  const isRolesList = pathname === "/admin/roles";

  const canReadTasks = hasPermission(user, "tasks", "read");
  const canReadUsers = hasPermission(user, "users", "read");
  const canReadRoles = hasPermission(user, "roles", "read");
  const hasManagementAccess = canReadTasks || canReadUsers || canReadRoles;
  const homeHref = hasManagementAccess ? "/admin" : "/tasks";

  const handleLogout = () => {
    setMobileOpen(false);
    clearSession();
    router.push("/login");
  };

  const renderSidebarBody = (isMobile = false) => {
    const narrow = collapsed && !isMobile;

    return (
      <div className="flex h-full flex-col">
        <div
          className={`flex h-16 items-center ${
            narrow ? "justify-center px-2" : "justify-between px-5"
          }`}
        >
          <Link
            href={homeHref}
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5"
          >
            <BrandMark />
            {narrow ? null : (
              <span className="text-base font-bold tracking-tight text-[#1c252e]">
                TaskFlow
              </span>
            )}
          </Link>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close sidebar"
              className="rounded-lg p-1.5 text-[#637381] transition hover:bg-slate-100"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-3">
          {/* OVERVIEW */}
          <div>
            {narrow ? null : (
              <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-[#919eab]">
                Overview
              </p>
            )}
            <div className="space-y-1">
              {hasManagementAccess ? (
                <Link
                  href="/admin"
                  onClick={() => setMobileOpen(false)}
                  title="Dashboard"
                  className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                    narrow ? "justify-center px-2" : ""
                  } ${
                    isDashboard
                      ? "bg-[#00a76f]/10 text-[#007867] font-semibold"
                      : "text-[#637381] hover:bg-[#f4f6f8] hover:text-[#1c252e]"
                  }`}
                >
                  <Gauge className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {narrow ? null : <span>App</span>}
                </Link>
              ) : null}

              <Link
                href="/tasks"
                onClick={() => setMobileOpen(false)}
                title="My Tasks"
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  narrow ? "justify-center px-2" : ""
                } ${
                  isMyTasks
                    ? "bg-[#00a76f]/10 text-[#007867] font-semibold"
                    : "text-[#637381] hover:bg-[#f4f6f8] hover:text-[#1c252e]"
                }`}
              >
                <ShieldCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
                {narrow ? null : <span>My Tasks</span>}
              </Link>
            </div>
          </div>

          {/* MANAGEMENT */}
          {hasManagementAccess ? (
            <div>
              {narrow ? null : (
                <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-[#919eab]">
                  Management
                </p>
              )}
              <div className="space-y-1">
                {canReadTasks ? (
                  <Link
                    href="/admin/tasks"
                    onClick={() => setMobileOpen(false)}
                    title="Tasks"
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                      narrow ? "justify-center px-2" : ""
                    } ${
                      isTasksList
                        ? "bg-[#00a76f]/10 text-[#007867] font-semibold"
                        : "text-[#637381] hover:bg-[#f4f6f8] hover:text-[#1c252e]"
                    }`}
                  >
                    <LayoutList className="h-5 w-5 shrink-0" aria-hidden="true" />
                    {narrow ? null : <span>Tasks</span>}
                  </Link>
                ) : null}

                {canReadUsers ? (
                  <Link
                    href="/admin/users"
                    onClick={() => setMobileOpen(false)}
                    title="Users"
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                      narrow ? "justify-center px-2" : ""
                    } ${
                      isUsersList
                        ? "bg-[#00a76f]/10 text-[#007867] font-semibold"
                        : "text-[#637381] hover:bg-[#f4f6f8] hover:text-[#1c252e]"
                    }`}
                  >
                    <Users className="h-5 w-5 shrink-0" aria-hidden="true" />
                    {narrow ? null : <span>Users</span>}
                  </Link>
                ) : null}

                {canReadRoles ? (
                  <Link
                    href="/admin/roles"
                    onClick={() => setMobileOpen(false)}
                    title="Roles"
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                      narrow ? "justify-center px-2" : ""
                    } ${
                      isRolesList
                        ? "bg-[#00a76f]/10 text-[#007867] font-semibold"
                        : "text-[#637381] hover:bg-[#f4f6f8] hover:text-[#1c252e]"
                    }`}
                  >
                    <Shield className="h-5 w-5 shrink-0" aria-hidden="true" />
                    {narrow ? null : <span>Roles</span>}
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* DEVELOPER */}
          {DEV_HELPERS_ENABLED ? (
            <div>
              {narrow ? null : (
                <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-[#919eab]">
                  Developer
                </p>
              )}
              <a
                href={`${API_BASE_URL}/swagger-ui/`}
                target="_blank"
                rel="noreferrer"
                title="Swagger API"
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-[#637381] transition hover:bg-[#f4f6f8] hover:text-[#1c252e] ${
                  narrow ? "justify-center px-2" : ""
                }`}
              >
                <TerminalSquare className="h-5 w-5 shrink-0" aria-hidden="true" />
                {narrow ? null : <span>Swagger API</span>}
              </a>
            </div>
          ) : null}
        </nav>

        <div className="border-t border-dashed border-slate-200 p-3">
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-[#637381] transition hover:bg-rose-50 hover:text-rose-700 ${
              narrow ? "justify-center px-2" : ""
            }`}
          >
            <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
            {narrow ? null : <span>Sign out</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-[#f9fafb]">
      {/* Desktop collapsible sidebar */}
      <aside
        className={`relative hidden shrink-0 border-r border-dashed border-slate-200 bg-white transition-[width] duration-200 lg:block ${
          collapsed ? "w-[82px]" : "w-[260px]"
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarBody(false)}</div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="fixed top-5 z-30 hidden h-6 w-6 -translate-x-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-[#637381] shadow-xs transition hover:bg-slate-50 lg:flex"
          style={{ left: collapsed ? 82 : 260 }}
        >
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#1c252e]/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] bg-white shadow-xl">
            {renderSidebarBody(true)}
          </aside>
        </div>
      ) : null}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200/70 bg-white/85 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#637381] transition hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-semibold text-[#1c252e]">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br from-[#1c252e] to-[#00a76f] text-[10px] font-bold text-white">
                TF
              </span>
              <span className="truncate">TaskFlow</span>
              <span className="hidden rounded-md bg-[#f4f6f8] px-1.5 py-0.5 text-[11px] font-semibold uppercase text-[#637381] sm:inline-block">
                {user?.role ?? "admin"}
              </span>
              <ChevronsUpDown
                className="hidden h-3.5 w-3.5 text-[#919eab] sm:block"
                aria-hidden="true"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {canReadTasks ? (
              <Link
                href="/admin/tasks"
                className="hidden items-center gap-2 rounded-full bg-[#f4f6f8] px-3 py-1.5 text-xs text-[#637381] transition hover:bg-slate-200/70 sm:inline-flex"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Search tasks</span>
                <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#637381] shadow-xs">
                  ⌘K
                </kbd>
              </Link>
            ) : null}

            {canReadUsers ? (
              <Link
                href="/admin/users"
                title="Users directory"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[#637381] transition hover:bg-[#f4f6f8] hover:text-[#1c252e]"
              >
                <Users className="h-4.5 w-4.5" aria-hidden="true" />
              </Link>
            ) : null}

            {DEV_HELPERS_ENABLED ? (
              <a
                href={`${API_BASE_URL}/swagger-ui/`}
                target="_blank"
                rel="noreferrer"
                title="OpenAPI / Swagger UI"
                className="hidden h-9 w-9 items-center justify-center rounded-full text-[#637381] transition hover:bg-[#f4f6f8] hover:text-[#1c252e] sm:inline-flex"
              >
                <Settings className="h-4.5 w-4.5" aria-hidden="true" />
              </a>
            ) : null}

            <AvatarCircle
              label={user?.full_name || user?.email || "Admin"}
              size="md"
              ring
            />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
