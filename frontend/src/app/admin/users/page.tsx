"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import { AddMemberModal } from "@/components/AddMemberModal";
import { AlertBanner } from "@/components/AlertBanner";
import { AuthGuard } from "@/components/AuthGuard";
import { EditMemberModal } from "@/components/EditMemberModal";
import { EmptyState } from "@/components/EmptyState";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { AdminShell } from "@/components/admin/AdminShell";
import { AvatarCircle } from "@/components/admin/AvatarCircle";
import { useAuth } from "@/context/AuthContext";
import { ApiError } from "@/lib/api/client";
import { createUser, deleteUser, listUsers, updateUser } from "@/lib/api/users";
import { listRoles } from "@/lib/api/roles";
import {
  formatRoleLabel,
  hasPermission,
  isWorkspaceAdminRole,
} from "@/lib/permissions";
import Link from "next/link";
import type {
  CreateUserRequest,
  RoleItem,
  TeamMember,
  UpdateUserRequest,
  UserRole,
} from "@/types/api";

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function AdminUsersContent() {
  const { token, user, refreshSession } = useAuth();
  const [users, setUsers] = useState<TeamMember[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [roleTab, setRoleTab] = useState<"all" | UserRole>("all");
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);

  const canWriteUsers = hasPermission(user, "users", "write");
  const canDeleteUsers = hasPermission(user, "users", "delete");
  const canReadRoles = hasPermission(user, "roles", "read");

  const loadUsers = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [usersRes, rolesRes] = await Promise.all([
        listUsers(token),
        canReadRoles ? listRoles(token) : Promise.resolve({ roles: [] }),
      ]);
      setUsers(usersRes.users);
      setRoles(rolesRes.roles);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load team members."
      );
    } finally {
      setLoading(false);
    }
  }, [token, canReadRoles]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    Promise.all([
      listUsers(token),
      canReadRoles ? listRoles(token) : Promise.resolve({ roles: [] }),
    ])
      .then(([usersRes, rolesRes]) => {
        if (!active) return;
        setUsers(usersRes.users);
        setRoles(rolesRes.roles);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError ? err.message : "Failed to load team members."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, canReadRoles]);

  const adminRoleSlugs = useMemo(() => {
    const set = new Set<string>(["admin"]);
    for (const r of roles) {
      if (isWorkspaceAdminRole(r)) set.add(r.slug);
    }
    return set;
  }, [roles]);

  const counts = useMemo(
    () => ({
      all: users.length,
      admin: users.filter((u) => adminRoleSlugs.has(u.role)).length,
      byRole: (slug: string) => users.filter((u) => u.role === slug).length,
    }),
    [users, adminRoleSlugs]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleTab !== "all" && u.role !== roleTab) return false;
      if (q && !`${u.full_name} ${u.email} ${u.role}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [users, roleTab, search]);

  const handleCreateMember = async (payload: CreateUserRequest) => {
    if (!token) return;
    setError(null);
    setSuccess(null);
    const created = await createUser(token, payload);
    setUsers((prev) =>
      [...prev, created].sort(
        (a, b) =>
          a.role.localeCompare(b.role) ||
          a.full_name.localeCompare(b.full_name)
      )
    );
    setSuccess(
      `Added ${created.full_name} (${created.email}) as ${created.role}. They can now sign in with 2FA at /login.`
    );
  };

  const handleUpdateMember = async (
    userId: string,
    payload: UpdateUserRequest
  ) => {
    if (!token) return;
    setError(null);
    setSuccess(null);
    try {
      const updated = await updateUser(token, userId, payload);
      setUsers((prev) =>
        prev
          .map((u) => (u.id === updated.id ? updated : u))
          .sort(
            (a, b) =>
              a.role.localeCompare(b.role) ||
              a.full_name.localeCompare(b.full_name)
          )
      );
      setSuccess(
        payload.role
          ? `Updated ${updated.full_name}'s role to ${updated.role}. Active RBAC permissions and Redis task cache refreshed.`
          : `Updated ${updated.full_name}'s profile.`
      );
      if (userId === user?.id) {
        await refreshSession();
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to update team member."
      );
      throw err;
    }
  };

  const handleRoleSelect = async (member: TeamMember, nextRole: UserRole) => {
    if (member.role === nextRole) return;
    setUpdatingRoleId(member.id);
    try {
      await handleUpdateMember(member.id, { role: nextRole });
    } catch {
      // Error banner is shown above.
    } finally {
      setUpdatingRoleId(null);
    }
  };

  const handleDeleteMember = async (member: TeamMember) => {
    if (!token) return;
    setDeletingUserId(member.id);
    setError(null);
    setSuccess(null);
    try {
      await deleteUser(token, member.id);
      setUsers((prev) => prev.filter((u) => u.id !== member.id));
      setSuccess(`Deleted team member "${member.full_name}".`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete team member."
      );
    } finally {
      setDeletingUserId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1c252e]">
            Team &amp; Roles
          </h1>
          <nav
            aria-label="Breadcrumb"
            className="mt-1 flex items-center gap-2 text-xs text-[#637381]"
          >
            <span className="font-medium text-[#1c252e]">Dashboard</span>
            <span className="h-1 w-1 rounded-full bg-[#919eab]" />
            <span className="font-medium text-[#1c252e]">Users</span>
            <span className="h-1 w-1 rounded-full bg-[#919eab]" />
            <span className="text-[#919eab]">Manage</span>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-[#1c252e] transition hover:bg-[#f4f6f8] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>

          {canReadRoles ? (
            <Link
              href="/admin/roles"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-[#1c252e] transition hover:bg-[#f4f6f8]"
            >
              <ShieldCheck className="h-4 w-4 text-[#00a76f]" aria-hidden="true" />
              <span>Manage Roles</span>
            </Link>
          ) : null}

          {canWriteUsers ? (
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#1c252e] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#00a76f]"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>Add Member</span>
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <AlertBanner
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      {success ? (
        <AlertBanner
          variant="success"
          message={success}
          onDismiss={() => setSuccess(null)}
        />
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_4px_20px_rgba(145,158,171,0.08)]">
        <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-100 px-5">
          {[
            {
              id: "all",
              label: "All",
              count: counts.all,
              badge: "bg-[#1c252e] text-white",
            },
            ...roles.map((r) => ({
              id: r.slug,
              label: r.name,
              count: counts.byRole(r.slug),
              badge: isWorkspaceAdminRole(r)
                ? "bg-[#00a76f]/12 text-[#007867]"
                : "bg-sky-100 text-sky-800",
            })),
          ].map((tab) => {
            const active = roleTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRoleTab(tab.id)}
                className={`relative flex shrink-0 items-center gap-2 py-4 text-sm font-semibold transition ${
                  active
                    ? "text-[#1c252e]"
                    : "text-[#637381] hover:text-[#1c252e]"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`tabular-nums inline-flex min-w-[24px] items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-bold ${tab.badge}`}
                >
                  {tab.count}
                </span>
                {active ? (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-t bg-[#1c252e]" />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="relative flex-1 sm:max-w-md">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#919eab]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search team member name or email..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-[#1c252e] outline-none transition placeholder:text-[#919eab] focus:border-[#00a76f]"
            />
          </div>
          <p className="text-xs text-[#637381]">
            Role changes apply immediately to active JWTs and invalidate Redis
            task cache.
          </p>
        </div>

        {loading ? (
          <LoadingSpinner label="Loading team members..." />
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching team members"
              description={
                search || roleTab !== "all"
                  ? "Try adjusting your search or role filter."
                  : "Add a team member to assign roles and delegate tasks."
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-[#f4f6f8] text-left text-xs font-semibold text-[#637381]">
                <tr>
                  <th className="px-5 py-3.5">Member</th>
                  <th className="px-4 py-3.5">Role</th>
                  <th className="px-4 py-3.5">Assigned Tasks</th>
                  <th className="hidden px-4 py-3.5 sm:table-cell">Joined</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dashed divide-slate-200/80">
                {filtered.map((member) => {
                  const isSelf = member.id === user?.id;
                  const isLastAdmin =
                    adminRoleSlugs.has(member.role) && counts.admin <= 1;
                  const roleLocked = isSelf || isLastAdmin;
                  const busy = updatingRoleId === member.id;

                  return (
                    <tr
                      key={member.id}
                      className="transition hover:bg-[#f9fafb]"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <AvatarCircle label={member.full_name} size="md" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="truncate font-semibold text-[#1c252e]">
                                {member.full_name}
                              </p>
                              {isSelf ? (
                                <span className="rounded-md bg-[#00a76f]/12 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#007867]">
                                  You
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate text-xs text-[#637381]">
                              {member.email}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Role for ${member.full_name}`}
                            value={member.role}
                            disabled={roleLocked || busy || !canWriteUsers}
                            onChange={(e) =>
                              void handleRoleSelect(
                                member,
                                e.target.value as UserRole
                              )
                            }
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold outline-none transition disabled:cursor-not-allowed disabled:opacity-75 ${
                              adminRoleSlugs.has(member.role)
                                ? "border-[#00a76f]/30 bg-[#00a76f]/10 text-[#007867] focus:border-[#00a76f]"
                                : "border-slate-200 bg-[#f4f6f8] text-[#1c252e] focus:border-[#1c252e]"
                            }`}
                          >
                            {roles.length > 0 ? (
                              roles.map((r) => (
                                <option key={r.slug} value={r.slug}>
                                  {r.name}
                                </option>
                              ))
                            ) : (
                              <>
                                <option value="admin">Admin</option>
                                <option value="staff">Staff</option>
                                {member.role !== "admin" &&
                                member.role !== "staff" ? (
                                  <option value={member.role}>
                                    {formatRoleLabel(member.role)}
                                  </option>
                                ) : null}
                              </>
                            )}
                          </select>

                          {busy ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin text-[#00a76f]"
                              aria-label="Updating role"
                            />
                          ) : isSelf ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#919eab]">
                              <ShieldCheck className="h-3 w-3" />
                              Locked
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <span
                          className={`tabular-nums inline-flex rounded-md px-2.5 py-1 text-xs font-bold ${
                            member.assigned_task_count > 0
                              ? "bg-sky-100 text-sky-800"
                              : "bg-slate-100 text-[#637381]"
                          }`}
                        >
                          {member.assigned_task_count} task
                          {member.assigned_task_count === 1 ? "" : "s"}
                        </span>
                      </td>

                      <td className="hidden px-4 py-4 whitespace-nowrap text-xs text-[#637381] sm:table-cell">
                        {formatDate(member.created_at)}
                      </td>

                      <td className="px-5 py-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {canWriteUsers ? (
                            <button
                              type="button"
                              onClick={() => setEditingMember(member)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1c252e] transition hover:bg-[#f4f6f8]"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                          ) : null}
                          {canDeleteUsers ? (
                            <button
                              type="button"
                              disabled={
                                isSelf ||
                                isLastAdmin ||
                                deletingUserId === member.id
                              }
                              onClick={() => void handleDeleteMember(member)}
                              title={
                                isSelf
                                  ? "Cannot delete your own account"
                                  : isLastAdmin
                                    ? "Cannot delete the last admin"
                                    : "Delete member"
                              }
                              aria-label={`Delete ${member.full_name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#637381] transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              {deletingUserId === member.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AddMemberModal
        open={addOpen}
        roles={roles}
        onClose={() => setAddOpen(false)}
        onSubmit={handleCreateMember}
      />

      <EditMemberModal
        member={editingMember}
        roles={roles}
        currentUserId={user?.id ?? ""}
        adminCount={counts.admin}
        onClose={() => setEditingMember(null)}
        onSubmit={handleUpdateMember}
      />
    </div>
  );
}

export default function AdminUsersPage() {
  return (
    <AuthGuard requiredModule="users" requiredAction="read">
      <AdminShell>
        <AdminUsersContent />
      </AdminShell>
    </AuthGuard>
  );
}
