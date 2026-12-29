"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { AlertBanner } from "@/components/AlertBanner";
import { AuthGuard } from "@/components/AuthGuard";
import { EmptyState } from "@/components/EmptyState";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { AdminShell } from "@/components/admin/AdminShell";
import { useAuth } from "@/context/AuthContext";
import { ApiError } from "@/lib/api/client";
import {
  createRole,
  deleteRole,
  listRoles,
  updateRole,
} from "@/lib/api/roles";
import {
  emptyPermissionMatrix,
  formatPermissionSummary,
  hasPermission,
  isWorkspaceAdminRole,
  PERMISSION_MODULES,
} from "@/lib/permissions";
import type {
  CreateRoleRequest,
  ModulePermission,
  RoleItem,
  UpdateRoleRequest,
} from "@/types/api";

type RoleTab = "all" | "system" | "custom" | "admin_access";

function toSlugPreview(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

interface RoleModalProps {
  mode: "create" | "edit";
  initial?: RoleItem | null;
  submitting: boolean;
  onClose: () => void;
  onCreate: (payload: CreateRoleRequest) => Promise<void>;
  onUpdate: (roleId: string, payload: UpdateRoleRequest) => Promise<void>;
}

function RoleModal({
  mode,
  initial,
  submitting,
  onClose,
  onCreate,
  onUpdate,
}: RoleModalProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [customSlug, setCustomSlug] = useState(initial?.slug ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [canManageWorkspace, setCanManageWorkspace] = useState(
    initial?.can_manage_workspace ?? false
  );
  const [permissions, setPermissions] = useState<ModulePermission[]>(
    initial?.permissions && initial.permissions.length > 0
      ? initial.permissions.map((p) => ({ ...p }))
      : emptyPermissionMatrix(initial?.can_manage_workspace ?? false)
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const isSystemAdmin = initial?.slug === "admin";
  const slugPreview = toSlugPreview(customSlug || name);

  const toggleCell = (
    moduleKey: string,
    field: "can_read" | "can_write" | "can_delete"
  ) => {
    if (isSystemAdmin) return;
    setPermissions((prev) =>
      prev.map((p) => {
        if (p.module !== moduleKey) return p;
        const nextVal = !p[field];
        const next = { ...p, [field]: nextVal };
        // Granting write or delete implies read; revoking read clears write and delete.
        if ((field === "can_write" || field === "can_delete") && nextVal) {
          next.can_read = true;
        } else if (field === "can_read" && !nextVal) {
          next.can_write = false;
          next.can_delete = false;
        }
        return next;
      })
    );
  };

  const toggleRowAll = (moduleKey: string) => {
    if (isSystemAdmin) return;
    setPermissions((prev) =>
      prev.map((p) => {
        if (p.module !== moduleKey) return p;
        const allEnabled = p.can_read && p.can_write && p.can_delete;
        return {
          ...p,
          can_read: !allEnabled,
          can_write: !allEnabled,
          can_delete: !allEnabled,
        };
      })
    );
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setValidationError("Role name must be at least 2 characters.");
      return;
    }
    setValidationError(null);

    try {
      if (mode === "create") {
        await onCreate({
          name: trimmedName,
          slug: customSlug.trim() ? toSlugPreview(customSlug) : undefined,
          description: description.trim(),
          can_manage_workspace: canManageWorkspace,
          permissions,
        });
      } else if (initial) {
        await onUpdate(initial.id, {
          name: trimmedName,
          description: description.trim(),
          can_manage_workspace: isSystemAdmin ? true : canManageWorkspace,
          permissions,
        });
      }
    } catch (err) {
      setValidationError(
        err instanceof ApiError
          ? err.message
          : mode === "create"
            ? "Failed to create role."
            : "Failed to update role."
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1c252e]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="role-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="role-modal-title"
              className="text-lg font-bold text-[#1c252e]"
            >
              {mode === "create" ? "Create new role" : "Edit role"}
            </h2>
            <p className="mt-0.5 text-xs text-[#637381]">
              Dynamic roles are stored in PostgreSQL and immediately available
              in team creation and editing.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {validationError ? (
            <AlertBanner variant="error" message={validationError} />
          ) : null}

          <div>
            <label
              htmlFor="role-name"
              className="block text-sm font-medium text-[#1c252e]"
            >
              Role name
            </label>
            <input
              id="role-name"
              type="text"
              autoFocus
              required
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., QA Engineer"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-[#1c252e] outline-none transition focus:border-[#00a76f] focus:ring-2 focus:ring-[#00a76f]/15"
            />
          </div>

          {mode === "create" ? (
            <div>
              <label
                htmlFor="role-slug"
                className="block text-sm font-medium text-[#1c252e]"
              >
                Slug{" "}
                <span className="font-normal text-[#919eab]">
                  (optional — auto-generated from name)
                </span>
              </label>
              <input
                id="role-slug"
                type="text"
                maxLength={40}
                value={customSlug}
                onChange={(e) => setCustomSlug(e.target.value)}
                placeholder={slugPreview || "qa_engineer"}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono text-sm text-[#1c252e] outline-none transition focus:border-[#00a76f] focus:ring-2 focus:ring-[#00a76f]/15"
              />
              {slugPreview ? (
                <p className="mt-1 text-xs text-[#637381]">
                  Stored key:{" "}
                  <code className="rounded bg-[#f4f6f8] px-1.5 py-0.5 font-mono text-[#1c252e]">
                    {slugPreview}
                  </code>
                </p>
              ) : null}
            </div>
          ) : (
            <div className="rounded-xl bg-[#f4f6f8] px-3.5 py-2.5 text-xs text-[#637381]">
              Role slug:{" "}
              <code className="font-mono font-semibold text-[#1c252e]">
                {initial?.slug}
              </code>
            </div>
          )}

          <div>
            <label
              htmlFor="role-description"
              className="block text-sm font-medium text-[#1c252e]"
            >
              Description
            </label>
            <textarea
              id="role-description"
              rows={2}
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Briefly describe what users with this role can do"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-[#1c252e] outline-none transition focus:border-[#00a76f] focus:ring-2 focus:ring-[#00a76f]/15"
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#1c252e]">
                Module permissions
              </span>
              <span className="text-[11px] text-[#637381]">
                Read / Write / Delete per module
              </span>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full text-xs">
                <thead className="bg-[#f4f6f8] text-left font-semibold text-[#637381]">
                  <tr>
                    <th className="px-3 py-2.5">Module</th>
                    <th className="w-16 px-2 py-2.5 text-center">Read</th>
                    <th className="w-16 px-2 py-2.5 text-center">Write</th>
                    <th className="w-16 px-2 py-2.5 text-center">Delete</th>
                    <th className="w-14 px-2 py-2.5 text-center">All</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {PERMISSION_MODULES.map((mod) => {
                    const entry = permissions.find(
                      (p) => p.module === mod.key
                    ) ?? {
                      module: mod.key,
                      can_read: false,
                      can_write: false,
                      can_delete: false,
                    };
                    const rowAll =
                      entry.can_read && entry.can_write && entry.can_delete;
                    return (
                      <tr key={mod.key}>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold text-[#1c252e]">
                            {mod.label}
                          </p>
                          <p className="hidden text-[11px] text-[#919eab] sm:block">
                            {mod.description}
                          </p>
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={entry.can_read}
                            disabled={isSystemAdmin}
                            onChange={() => toggleCell(mod.key, "can_read")}
                            aria-label={`${mod.label} read`}
                            className="h-4 w-4 rounded border-slate-300 text-[#00a76f] focus:ring-[#00a76f] disabled:opacity-50"
                          />
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={entry.can_write}
                            disabled={isSystemAdmin}
                            onChange={() => toggleCell(mod.key, "can_write")}
                            aria-label={`${mod.label} write`}
                            className="h-4 w-4 rounded border-slate-300 text-[#00a76f] focus:ring-[#00a76f] disabled:opacity-50"
                          />
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={entry.can_delete}
                            disabled={isSystemAdmin}
                            onChange={() => toggleCell(mod.key, "can_delete")}
                            aria-label={`${mod.label} delete`}
                            className="h-4 w-4 rounded border-slate-300 text-rose-500 focus:ring-rose-500 disabled:opacity-50"
                          />
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            disabled={isSystemAdmin}
                            onClick={() => toggleRowAll(mod.key)}
                            className={`rounded px-2 py-0.5 text-[10px] font-bold transition disabled:opacity-40 ${
                              rowAll
                                ? "bg-[#00a76f]/15 text-[#007867]"
                                : "bg-slate-100 text-[#637381] hover:bg-slate-200"
                            }`}
                          >
                            {rowAll ? "Clear" : "All"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {isSystemAdmin ? (
              <p className="mt-1.5 text-[11px] text-[#637381]">
                System <code className="font-mono">admin</code> always keeps full
                read, write, and delete access to prevent lockout.
              </p>
            ) : (
              <label className="mt-2.5 flex items-center gap-2 text-xs text-[#637381]">
                <input
                  type="checkbox"
                  checked={canManageWorkspace}
                  onChange={(e) => setCanManageWorkspace(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#00a76f] focus:ring-[#00a76f]"
                />
                <span>Also allow Admin overview dashboard (`/admin`)</span>
              </label>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#1c252e] transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1c252e] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#00a76f] disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>
                {submitting
                  ? mode === "create"
                    ? "Creating..."
                    : "Saving..."
                  : mode === "create"
                    ? "Create role"
                    : "Save changes"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function AdminRolesContent() {
  const { token, user, refreshSession } = useAuth();
  const canWriteRoles = hasPermission(user, "roles", "write");
  const canDeleteRoles = hasPermission(user, "roles", "delete");
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<RoleTab>("all");
  const [search, setSearch] = useState("");
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadRoles = useCallback(
    async (isRefresh: boolean) => {
      if (!token) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await listRoles(token);
        setRoles(res.roles);
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : "Failed to load roles."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    if (!token) return;
    let active = true;
    listRoles(token)
      .then((res) => {
        if (!active) return;
        setRoles(res.roles);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError ? err.message : "Failed to load roles."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const counts = useMemo(
    () => ({
      all: roles.length,
      system: roles.filter((r) => r.is_system).length,
      custom: roles.filter((r) => !r.is_system).length,
      admin_access: roles.filter(
        (r) => r.can_manage_workspace || isWorkspaceAdminRole(r)
      ).length,
    }),
    [roles]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return roles.filter((r) => {
      if (activeTab === "system" && !r.is_system) return false;
      if (activeTab === "custom" && r.is_system) return false;
      if (
        activeTab === "admin_access" &&
        !r.can_manage_workspace &&
        !isWorkspaceAdminRole(r)
      ) {
        return false;
      }
      if (q) {
        const hay = `${r.name} ${r.slug} ${r.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [roles, activeTab, search]);

  const handleCreate = async (payload: CreateRoleRequest) => {
    if (!token) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const created = await createRole(token, payload);
      setRoles((prev) => [...prev, created]);
      setSuccess(
        `Created role "${created.name}" (${created.slug}). It is now available when adding or editing team members.`
      );
      setModalMode(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create role.");
      throw err;
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdate = async (roleId: string, payload: UpdateRoleRequest) => {
    if (!token) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await updateRole(token, roleId, payload);
      setRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      if (user?.role === updated.slug) {
        await refreshSession();
      }
      setSuccess(
        `Updated role "${updated.name}". Affected auth caches invalidated.`
      );
      setModalMode(null);
      setEditingRole(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update role.");
      throw err;
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (role: RoleItem) => {
    if (!token) return;
    setDeletingId(role.id);
    setError(null);
    setSuccess(null);
    try {
      await deleteRole(token, role.id);
      setRoles((prev) => prev.filter((r) => r.id !== role.id));
      setSuccess(`Deleted custom role "${role.name}".`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete role.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1c252e]">
            Roles
          </h1>
          <nav
            aria-label="Breadcrumb"
            className="mt-1 flex items-center gap-2 text-xs text-[#637381]"
          >
            <span className="font-medium text-[#1c252e]">Dashboard</span>
            <span className="h-1 w-1 rounded-full bg-[#919eab]" />
            <span className="font-medium text-[#1c252e]">Roles</span>
            <span className="h-1 w-1 rounded-full bg-[#919eab]" />
            <span className="text-[#919eab]">List</span>
          </nav>
        </div>

        {canWriteRoles ? (
          <button
            type="button"
            onClick={() => {
              setEditingRole(null);
              setModalMode("create");
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1c252e] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#00a76f] sm:w-auto"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New role</span>
          </button>
        ) : null}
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
          {(
            [
              { id: "all", label: "All", count: counts.all, badge: "bg-[#1c252e] text-white" },
              { id: "system", label: "System", count: counts.system, badge: "bg-slate-200 text-slate-800" },
              { id: "custom", label: "Custom", count: counts.custom, badge: "bg-sky-100 text-sky-800" },
              { id: "admin_access", label: "Admin Access", count: counts.admin_access, badge: "bg-[#00a76f]/15 text-[#007867]" },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex shrink-0 items-center gap-2 py-4 text-sm font-semibold transition ${
                  active ? "text-[#1c252e]" : "text-[#637381] hover:text-[#1c252e]"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`inline-flex min-w-[24px] items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-bold ${tab.badge}`}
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

        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-5">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#919eab]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search role name, slug, or description..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-[#1c252e] outline-none transition placeholder:text-[#919eab] focus:border-[#00a76f]"
            />
          </div>

          <button
            type="button"
            onClick={() => void loadRoles(true)}
            disabled={loading || refreshing}
            title="Refresh roles"
            className="inline-flex h-10 w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-[#637381] transition hover:bg-[#f4f6f8] hover:text-[#1c252e] disabled:opacity-60 sm:w-10 sm:px-0"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span className="sm:hidden">Refresh</span>
          </button>
        </div>

        {loading ? (
          <LoadingSpinner label="Loading roles from PostgreSQL..." />
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching roles"
              description="Create a custom role or clear the search filter."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-sm">
              <thead className="bg-[#f4f6f8] text-left text-xs font-semibold text-[#637381]">
                <tr>
                  <th className="px-5 py-3.5">Role</th>
                  <th className="hidden w-56 px-3 py-3.5 sm:table-cell">Permissions (R/W/D)</th>
                  <th className="w-20 px-3 py-3.5">Members</th>
                  <th className="hidden w-20 px-3 py-3.5 md:table-cell">Type</th>
                  <th className="w-24 px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dashed divide-slate-200/80">
                {filtered.map((role) => {
                  const cannotDelete = role.is_system || role.user_count > 0;
                  return (
                    <tr key={role.id} className="hover:bg-[#f9fafb]">
                      <td className="min-w-0 px-5 py-4">
                        <div className="flex min-w-0 items-start gap-3">
                          <span
                            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              role.can_manage_workspace
                                ? "bg-[#00a76f]/12 text-[#007867]"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {role.can_manage_workspace ? (
                              <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
                            ) : (
                              <Shield className="h-4.5 w-4.5" aria-hidden="true" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold text-[#1c252e]">
                                {role.name}
                              </p>
                              <code className="rounded bg-[#f4f6f8] px-1.5 py-0.5 font-mono text-[11px] text-[#637381]">
                                {role.slug}
                              </code>
                            </div>
                            <p className="mt-0.5 truncate text-xs text-[#637381]">
                              {role.description || "No description provided."}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="hidden px-3 py-4 sm:table-cell">
                        <div className="flex flex-wrap gap-1">
                          {(role.permissions ?? []).map((p) => {
                            const summary = formatPermissionSummary(p);
                            const enabled = summary !== "—";
                            return (
                              <span
                                key={p.module}
                                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold capitalize ${
                                  enabled
                                    ? "bg-[#00a76f]/12 text-[#007867]"
                                    : "bg-slate-100 text-[#919eab]"
                                }`}
                              >
                                {p.module}: {summary}
                              </span>
                            );
                          })}
                        </div>
                      </td>
                      <td className="px-3 py-4 font-semibold text-[#1c252e] whitespace-nowrap">
                        {role.user_count}
                      </td>
                      <td className="hidden px-3 py-4 whitespace-nowrap md:table-cell">
                        <span
                          className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            role.is_system
                              ? "bg-slate-200 text-slate-700"
                              : "bg-sky-100 text-sky-800"
                          }`}
                        >
                          {role.is_system ? "System" : "Custom"}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canWriteRoles ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRole(role);
                                setModalMode("edit");
                              }}
                              title="Edit role"
                              aria-label={`Edit role ${role.name}`}
                              className="rounded-lg p-1.5 text-[#637381] transition hover:bg-slate-100 hover:text-[#1c252e]"
                            >
                              <Pencil className="h-4 w-4" aria-hidden="true" />
                            </button>
                          ) : null}
                          {canDeleteRoles ? (
                            <button
                              type="button"
                              disabled={cannotDelete || deletingId === role.id}
                              onClick={() => void handleDelete(role)}
                              title={
                                role.is_system
                                  ? "System roles cannot be deleted"
                                  : role.user_count > 0
                                    ? "Reassign users before deleting this role"
                                    : "Delete role"
                              }
                              aria-label={`Delete role ${role.name}`}
                              className="rounded-lg p-1.5 text-[#637381] transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              {deletingId === role.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                          ) : null}
                          {!canWriteRoles && !canDeleteRoles ? (
                            <span className="text-xs text-[#919eab]">View only</span>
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

      {modalMode ? (
        <RoleModal
          key={modalMode === "edit" ? editingRole?.id ?? "edit" : "create"}
          mode={modalMode}
          initial={editingRole}
          submitting={submitting}
          onClose={() => {
            setModalMode(null);
            setEditingRole(null);
          }}
          onCreate={handleCreate}
          onUpdate={handleUpdate}
        />
      ) : null}
    </div>
  );
}

export default function AdminRolesPage() {
  return (
    <AuthGuard requiredModule="roles" requiredAction="read">
      <AdminShell>
        <AdminRolesContent />
      </AdminShell>
    </AuthGuard>
  );
}
