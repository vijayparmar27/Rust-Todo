"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { AlertBanner } from "@/components/AlertBanner";
import { AuthGuard } from "@/components/AuthGuard";
import { CacheStatusPill } from "@/components/CacheStatusPill";
import { EmptyState } from "@/components/EmptyState";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { PriorityBadge } from "@/components/PriorityBadge";
import { RoleBadge } from "@/components/RoleBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { TaskImageGallery } from "@/components/TaskImageGallery";
import { TaskViewModal } from "@/components/TaskViewModal";
import { UserAvatar } from "@/components/UserAvatar";
import { AdminShell } from "@/components/admin/AdminShell";
import { TaskModal } from "@/components/admin/TaskModal";
import { useAuth } from "@/context/AuthContext";
import { uploadTaskImage } from "@/lib/api/attachments";
import { ApiError } from "@/lib/api/client";
import {
  createTask,
  deleteTask,
  updateTask,
  viewMyTasks,
} from "@/lib/api/tasks";
import { listUsers } from "@/lib/api/users";
import { hasAnyAdminPermission, hasPermission } from "@/lib/permissions";
import type {
  CreateTaskRequest,
  MyTaskItem,
  TaskDetail,
  TaskPriority,
  TaskStatus,
  UpdateTaskRequest,
  UserSummary,
  ViewMyTasksResponse,
} from "@/types/api";

const GROUPS: {
  status: TaskStatus;
  label: string;
  barClass: string;
}[] = [
  { status: "todo", label: "To-do", barClass: "bg-[#3b82f6]" },
  { status: "in_progress", label: "In Progress", barClass: "bg-[#f59e0b]" },
  { status: "done", label: "Done", barClass: "bg-[#00a76f]" },
];

const PRIORITY_PILL: Record<TaskPriority, { label: string; className: string }> = {
  high: {
    label: "HIGH",
    className: "bg-[#fdecea] text-[#b42318]",
  },
  medium: {
    label: "MEDIUM",
    className: "bg-[#fef3e2] text-[#b54708]",
  },
  low: {
    label: "LOW",
    className: "bg-[#ece9fe] text-[#5925dc]",
  },
};

const PRIORITY_STRIPE: Record<TaskPriority, string> = {
  high: "bg-rose-500",
  medium: "bg-amber-400",
  low: "bg-emerald-500",
};

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 1,
  medium: 2,
  low: 3,
};

function toEditableTaskDetail(
  item: MyTaskItem,
  currentUser: UserSummary | null
): TaskDetail {
  return {
    id: item.id,
    title: item.title,
    description: "",
    status: item.status,
    priority: item.priority,
    created_by_id: currentUser?.id ?? "",
    created_by_email: currentUser?.email ?? item.assigned_to,
    assigned_to_id:
      currentUser && currentUser.email === item.assigned_to
        ? currentUser.id
        : null,
    assigned_to: item.assigned_to,
    created_at: "",
    updated_at: "",
  };
}

function StaffTasksContent() {
  const { token, user } = useAuth();

  const canWriteTasks = hasPermission(user, "tasks", "write");
  const canDeleteTasks = hasPermission(user, "tasks", "delete");
  const canReadUsers = hasPermission(user, "users", "read");

  const [data, setData] = useState<ViewMyTasksResponse | null>(null);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<"list" | "cards">("list");
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | TaskStatus>("all");
  const [priorityFilter, setPriorityFilter] = useState<"all" | TaskPriority>("all");
  const [collapsed, setCollapsed] = useState<Record<TaskStatus, boolean>>({
    todo: false,
    in_progress: false,
    done: false,
  });
  const [expandedImagesId, setExpandedImagesId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [copiedTaskId, setCopiedTaskId] = useState<string | null>(null);

  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [createInitialStatus, setCreateInitialStatus] =
    useState<TaskStatus>("todo");
  const [editingTask, setEditingTask] = useState<TaskDetail | null>(null);
  const [viewingTask, setViewingTask] = useState<MyTaskItem | null>(null);
  const [submittingModal, setSubmittingModal] = useState(false);

  const [rbacTesting, setRbacTesting] = useState(false);
  const [rbacResult, setRbacResult] = useState<{
    variant: "error" | "warning" | "success";
    title: string;
    message: string;
  } | null>(null);

  const loadTasks = useCallback(
    async (isManualRefresh: boolean) => {
      if (!token) return;
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await viewMyTasks(token);
        setData(res);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to load your assigned tasks."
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
    viewMyTasks(token)
      .then((res) => {
        if (!active) return;
        setData(res);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to load your assigned tasks."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!token || !canWriteTasks || !canReadUsers) return;
    let active = true;
    listUsers(token)
      .then((res) => {
        if (active) setUsers(res.users);
      })
      .catch(() => {
        // Fallback to current user in modal assignee list.
      });
    return () => {
      active = false;
    };
  }, [token, canWriteTasks, canReadUsers]);

  const assignableUsers = useMemo<UserSummary[]>(() => {
    if (users.length > 0) return users;
    return user ? [user] : [];
  }, [users, user]);

  const usersByEmail = useMemo(
    () => new Map(assignableUsers.map((u) => [u.email, u])),
    [assignableUsers]
  );

  const statusCounts = useMemo(() => {
    const counts = { todo: 0, in_progress: 0, done: 0 };
    for (const t of data?.tasks ?? []) {
      counts[t.status] += 1;
    }
    return counts;
  }, [data]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.tasks ?? []).filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.assigned_to.toLowerCase().includes(q)
      );
    });
  }, [data, search, statusFilter, priorityFilter]);

  const groupedTasks = useMemo(() => {
    const map: Record<TaskStatus, MyTaskItem[]> = {
      todo: [],
      in_progress: [],
      done: [],
    };
    for (const task of filteredTasks) {
      map[task.status].push(task);
    }
    for (const status of Object.keys(map) as TaskStatus[]) {
      map[status].sort(
        (a, b) =>
          PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
          a.title.localeCompare(b.title)
      );
    }
    return map;
  }, [filteredTasks]);

  const visibleGroups = useMemo(
    () =>
      statusFilter === "all"
        ? GROUPS
        : GROUPS.filter((g) => g.status === statusFilter),
    [statusFilter]
  );

  const handleCopyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedTaskId(id);
      setTimeout(() => setCopiedTaskId(null), 1500);
    } catch {
      // Clipboard may be unavailable.
    }
  };

  const handleOpenCreate = (status: TaskStatus = "todo") => {
    if (!canWriteTasks) return;
    setEditingTask(null);
    setCreateInitialStatus(status);
    setModalMode("create");
  };

  const handleOpenEdit = (item: MyTaskItem) => {
    if (!canWriteTasks) return;
    setOpenMenuId(null);
    setEditingTask(toEditableTaskDetail(item, user));
    setModalMode("edit");
  };

  const handleCloseModal = () => {
    setModalMode(null);
    setEditingTask(null);
  };

  const handleCreateTask = async (
    payload: CreateTaskRequest,
    files: File[]
  ) => {
    if (!token || !canWriteTasks) return;
    setSubmittingModal(true);
    setError(null);
    setSuccess(null);
    try {
      const assignedPayload: CreateTaskRequest = {
        ...payload,
        assigned_to_id:
          payload.assigned_to_id ?? (canReadUsers ? undefined : user?.id),
      };
      const created = await createTask(token, assignedPayload);
      for (const file of files) {
        await uploadTaskImage(token, created.id, file);
      }
      handleCloseModal();
      setSuccess(
        `Created task "${created.title}"${
          created.assigned_to ? ` assigned to ${created.assigned_to}` : ""
        }.`
      );
      await loadTasks(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to create task."
      );
    } finally {
      setSubmittingModal(false);
    }
  };

  const handleUpdateTask = async (
    taskId: string,
    payload: UpdateTaskRequest
  ) => {
    if (!token || !canWriteTasks) return;
    setSubmittingModal(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await updateTask(token, taskId, payload);
      handleCloseModal();
      setSuccess(
        `Updated "${updated.title}". Redis task cache invalidated.`
      );
      await loadTasks(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to update task."
      );
    } finally {
      setSubmittingModal(false);
    }
  };

  const handleQuickStatusChange = async (
    item: MyTaskItem,
    nextStatus: TaskStatus
  ) => {
    setOpenMenuId(null);
    if (!token || !canWriteTasks || item.status === nextStatus) return;
    setError(null);
    setSuccess(null);
    try {
      await updateTask(token, item.id, { status: nextStatus });
      const label = GROUPS.find((g) => g.status === nextStatus)?.label ?? nextStatus;
      setSuccess(
        `Moved "${item.title}" to ${label}. Redis task cache invalidated.`
      );
      await loadTasks(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to update status."
      );
    }
  };

  const handleDeleteTask = async (item: MyTaskItem) => {
    if (!token || !canDeleteTasks) return;
    const confirmed = window.confirm(
      `Delete task "${item.title}"? This cannot be undone.`
    );
    if (!confirmed) return;

    setError(null);
    setSuccess(null);
    try {
      await deleteTask(token, item.id);
      setSuccess(`Deleted "${item.title}". Redis task cache invalidated.`);
      await loadTasks(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete task."
      );
    }
  };

  const handleRbacCreateAttempt = async () => {
    if (!token) return;
    setRbacTesting(true);
    setRbacResult(null);
    try {
      const created = await createTask(token, {
        title: "Unauthorized RBAC Probe Task",
        description: "Testing POST /tasks permission boundary.",
        status: "todo",
        priority: "low",
      });
      setRbacResult({
        variant: "success",
        title: "Task Created (tasks:write Allowed)",
        message: `Your "${data?.user.role ?? user?.role}" role has 'tasks:write' permission. Created "${created.title}".`,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setRbacResult({
          variant: "error",
          title: "403 Forbidden — Blocked as Expected",
          message: err.message,
        });
      } else {
        setRbacResult({
          variant: "warning",
          title: "Request Failed",
          message:
            err instanceof ApiError
              ? err.message
              : "Unexpected error occurred.",
        });
      }
    } finally {
      setRbacTesting(false);
    }
  };

  return (
    <div className="space-y-5">
      {error ? (
        <AlertBanner
          variant="error"
          title="Action failed"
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
        {/* Editorial Header */}
        <div className="px-5 pt-6 pb-5 sm:px-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#00a76f]">
                  Personal Queue
                </span>
                {data ? <RoleBadge role={data.user.role} /> : null}
                {canWriteTasks ? (
                  <span className="rounded-full bg-[#00a76f]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#007867]">
                    tasks:write
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#637381]">
                    Read-only
                  </span>
                )}
              </div>

              <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#1c252e] sm:text-3xl">
                My Assigned Tasks
              </h1>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-[#637381]">
                Live data from{" "}
                <code className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-[#1c252e]">
                  GET /tasks/view-my-tasks
                </code>{" "}
                backed by PostgreSQL and cached per user in Redis.
              </p>

              {data ? (
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#637381]">
                  <span className="inline-flex items-center gap-2">
                    <UserAvatar
                      name={user?.full_name ?? data.user.email}
                      seed={data.user.email}
                      size="sm"
                    />
                    <span className="font-medium text-[#1c252e]">
                      {data.user.email}
                    </span>
                  </span>
                  <span className="tabular-nums">
                    <strong className="text-[#1c252e]">
                      {data.summary.total_assigned_tasks}
                    </strong>{" "}
                    assigned &bull; {statusCounts.todo} To-do &bull;{" "}
                    {statusCounts.in_progress} In Progress &bull;{" "}
                    {statusCounts.done} Done
                  </span>
                </div>
              ) : null}
            </div>

            <div className="flex flex-col items-start gap-3 sm:items-end">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadTasks(true)}
                  disabled={loading || refreshing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-[#1c252e] shadow-[0_1px_2px_rgba(28,37,46,0.06)] transition hover:border-slate-300 hover:bg-[#f9fafb] disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  <span>{refreshing ? "Refreshing..." : "Refresh Cache"}</span>
                </button>

                {canWriteTasks ? (
                  <button
                    type="button"
                    onClick={() => handleOpenCreate("todo")}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1c252e] px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-[#00a76f]"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>New Task</span>
                  </button>
                ) : null}
              </div>

              {data ? (
                <div className="flex flex-col items-start gap-1 sm:items-end">
                  <CacheStatusPill hit={data.cache.hit} />
                  <p className="text-[11px] text-[#919eab]">
                    Click Refresh Cache to verify MISS → HIT
                  </p>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Tab Bar + Search + Priority + List/Cards Switch */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-slate-200/80 px-5 sm:px-7">
          <div className="flex items-center gap-5 overflow-x-auto">
            {(
              [
                {
                  key: "all",
                  label: "All",
                  count: data?.tasks.length ?? 0,
                },
                { key: "todo", label: "To-do", count: statusCounts.todo },
                {
                  key: "in_progress",
                  label: "In Progress",
                  count: statusCounts.in_progress,
                },
                { key: "done", label: "Done", count: statusCounts.done },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`relative inline-flex shrink-0 items-center gap-2 py-3.5 text-sm font-semibold transition ${
                    active
                      ? "text-[#007867]"
                      : "text-[#637381] hover:text-[#1c252e]"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="tabular-nums rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-[#637381]">
                    {tab.count}
                  </span>
                  {active ? (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-t bg-[#00a76f]" />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 py-2">
            {searchOpen || search ? (
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#919eab]"
                  aria-hidden="true"
                />
                <input
                  id="my-tasks-search"
                  name="my-tasks-search"
                  type="search"
                  autoFocus
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search my tasks..."
                  className="w-40 rounded-lg border border-slate-200 bg-[#f9fafb] py-1.5 pl-8 pr-7 text-xs text-[#1c252e] outline-none transition focus:border-[#00a76f] focus:bg-white sm:w-52"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setSearchOpen(false);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 text-[#919eab] hover:text-[#1c252e]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-[#637381] transition hover:bg-[#f4f6f8] hover:text-[#1c252e]"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                <span>Search</span>
              </button>
            )}

            <select
              id="my-tasks-priority-filter"
              name="my-tasks-priority-filter"
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) =>
                setPriorityFilter(e.target.value as "all" | TaskPriority)
              }
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#1c252e] outline-none transition hover:border-slate-300 focus:border-[#00a76f]"
            >
              <option value="all">All priorities</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <div
              className="inline-flex items-center rounded-lg bg-[#f4f6f8] p-0.5"
              role="group"
              aria-label="View layout"
            >
              <button
                type="button"
                onClick={() => setViewMode("list")}
                aria-pressed={viewMode === "list"}
                title="List view"
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  viewMode === "list"
                    ? "bg-white text-[#1c252e] shadow-[0_1px_2px_rgba(28,37,46,0.08)]"
                    : "text-[#637381] hover:text-[#1c252e]"
                }`}
              >
                <List className="h-3.5 w-3.5" aria-hidden="true" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                aria-pressed={viewMode === "cards"}
                title="Card view"
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  viewMode === "cards"
                    ? "bg-white text-[#1c252e] shadow-[0_1px_2px_rgba(28,37,46,0.08)]"
                    : "text-[#637381] hover:text-[#1c252e]"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cards</span>
              </button>
            </div>
          </div>
        </div>

        {/* Body */}
        {loading ? (
          <div className="p-8">
            <LoadingSpinner label="Fetching assigned tasks..." />
          </div>
        ) : !data || data.tasks.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No tasks assigned yet"
              description={
                canWriteTasks
                  ? "Use + New Task to create your first task, or ask an admin to assign work to you."
                  : "An Admin can assign tasks to your account from the Admin Console."
              }
            />
          </div>
        ) : filteredTasks.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching tasks"
              description="Try clearing your search or filters."
            />
          </div>
        ) : viewMode === "list" ? (
          <div className="divide-y divide-slate-200/80">
            {visibleGroups.map((group) => {
              const items = groupedTasks[group.status];
              const isCollapsed = collapsed[group.status];

              return (
                <section key={group.status}>
                  <div className="flex items-center justify-between bg-[#f4f6f8]/80 px-5 py-2.5 sm:px-7">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsed((prev) => ({
                          ...prev,
                          [group.status]: !prev[group.status],
                        }))
                      }
                      className="flex items-center gap-3 text-left"
                    >
                      {isCollapsed ? (
                        <ChevronRight
                          className="h-4 w-4 text-[#637381]"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className="h-4 w-4 text-[#637381]"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={`h-5 w-1 rounded-full ${group.barClass}`}
                        aria-hidden="true"
                      />
                      <span className="text-sm font-semibold text-[#1c252e]">
                        {group.label}
                      </span>
                      <span className="tabular-nums inline-flex min-w-[22px] items-center justify-center rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-semibold text-[#637381]">
                        {items.length}
                      </span>
                    </button>

                    {canWriteTasks ? (
                      <button
                        type="button"
                        onClick={() => handleOpenCreate(group.status)}
                        title={`Add task to ${group.label}`}
                        aria-label={`Add task to ${group.label}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#637381] transition hover:bg-white hover:text-[#1c252e] hover:shadow-2xs"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>

                  {!isCollapsed ? (
                    items.length === 0 ? (
                      <div className="border-t border-slate-100 px-7 py-4 text-xs italic text-[#919eab]">
                        {canWriteTasks
                          ? `No tasks in ${group.label}. Click + to add one.`
                          : `No tasks in ${group.label}.`}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[640px] border-t border-slate-100 text-sm">
                          <thead className="border-b border-slate-100 text-left text-xs font-medium text-[#919eab]">
                            <tr>
                              <th className="py-2.5 pl-5 pr-3 font-medium sm:pl-7">
                                Task name
                              </th>
                              <th className="w-32 px-3 py-2.5 font-medium">
                                Task ID
                              </th>
                              <th className="w-52 px-3 py-2.5 font-medium">
                                Assignee
                              </th>
                              <th className="w-32 px-3 py-2.5 font-medium">
                                Priority
                              </th>
                              <th className="w-28 py-2.5 pl-2 pr-5 text-right font-medium sm:pr-7">
                                {canWriteTasks || canDeleteTasks
                                  ? "Actions"
                                  : "Images"}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {items.map((task) => {
                              const assignee = usersByEmail.get(
                                task.assigned_to
                              );
                              const imagesOpen = expandedImagesId === task.id;

                              return (
                                <Fragment key={task.id}>
                                  <tr className="group relative bg-white transition hover:bg-[#f9fafb]">
                                    <td className="py-3.5 pl-5 pr-3 sm:pl-7">
                                      <button
                                        type="button"
                                        onClick={() => setViewingTask(task)}
                                        className="text-left font-medium text-[#1c252e] transition hover:text-[#007867]"
                                      >
                                        {task.title}
                                      </button>
                                    </td>

                                    <td className="px-3 py-3.5 whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleCopyId(task.id)
                                        }
                                        title={`Copy ID: ${task.id}`}
                                        aria-label={`Copy task ID for ${task.title}`}
                                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-[#637381] transition hover:bg-slate-100 hover:text-[#1c252e]"
                                      >
                                        {copiedTaskId === task.id ? (
                                          <>
                                            <Check className="h-3 w-3 text-[#00a76f]" />
                                            <span className="text-[#007867]">
                                              Copied
                                            </span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="h-3 w-3" />
                                            <span>{task.id.slice(0, 8)}</span>
                                          </>
                                        )}
                                      </button>
                                    </td>

                                    <td className="px-3 py-3.5 whitespace-nowrap text-sm text-[#454f5b]">
                                      {assignee?.full_name ??
                                        (user?.email === task.assigned_to
                                          ? user.full_name
                                          : task.assigned_to)}
                                    </td>

                                    <td className="px-3 py-3.5 whitespace-nowrap">
                                      <span
                                        className={`inline-flex min-w-[74px] items-center justify-center rounded-md px-2.5 py-1 text-[11px] font-bold tracking-wide ${PRIORITY_PILL[task.priority].className}`}
                                      >
                                        {PRIORITY_PILL[task.priority].label}
                                      </span>
                                    </td>

                                    <td className="relative py-3.5 pl-2 pr-5 text-right whitespace-nowrap sm:pr-7">
                                      <div className="inline-flex items-center gap-0.5">
                                        <button
                                          type="button"
                                          onClick={() => setViewingTask(task)}
                                          title="View task"
                                          aria-label={`View ${task.title}`}
                                          className="rounded-md p-1 text-[#637381] hover:bg-slate-200/70 hover:text-[#007867]"
                                        >
                                          <Eye
                                            className="h-3.5 w-3.5"
                                            aria-hidden="true"
                                          />
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() =>
                                            setExpandedImagesId((prev) =>
                                              prev === task.id ? null : task.id
                                            )
                                          }
                                          title={
                                            imagesOpen
                                              ? "Hide images"
                                              : "View images"
                                          }
                                          aria-label={
                                            imagesOpen
                                              ? `Hide images for ${task.title}`
                                              : `View images for ${task.title}`
                                          }
                                          className={`rounded-md p-1 transition ${
                                            imagesOpen
                                              ? "bg-[#00a76f]/12 text-[#007867]"
                                              : "text-[#637381] hover:bg-slate-200/70 hover:text-[#1c252e]"
                                          }`}
                                        >
                                          <ImageIcon
                                            className="h-3.5 w-3.5"
                                            aria-hidden="true"
                                          />
                                        </button>

                                        {canWriteTasks ? (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleOpenEdit(task)
                                              }
                                              title="Edit task"
                                              aria-label={`Edit ${task.title}`}
                                              className="rounded-md p-1 text-[#637381] hover:bg-slate-200/70 hover:text-[#1c252e]"
                                            >
                                              <Pencil
                                                className="h-3.5 w-3.5"
                                                aria-hidden="true"
                                              />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setOpenMenuId((prev) =>
                                                  prev === task.id
                                                    ? null
                                                    : task.id
                                                )
                                              }
                                              title="Move status"
                                              aria-label={`Move status for ${task.title}`}
                                              className="rounded-md p-1 text-[#637381] hover:bg-slate-200/70 hover:text-[#1c252e]"
                                            >
                                              <MoreHorizontal
                                                className="h-4 w-4"
                                                aria-hidden="true"
                                              />
                                            </button>
                                          </>
                                        ) : null}

                                        {canDeleteTasks ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void handleDeleteTask(task)
                                            }
                                            title="Delete task"
                                            aria-label={`Delete ${task.title}`}
                                            className="rounded-md p-1 text-[#637381] hover:bg-rose-50 hover:text-rose-600"
                                          >
                                            <Trash2
                                              className="h-3.5 w-3.5"
                                              aria-hidden="true"
                                            />
                                          </button>
                                        ) : null}
                                      </div>

                                      {openMenuId === task.id ? (
                                        <div className="absolute right-6 top-11 z-30 w-40 rounded-xl border border-slate-200 bg-white p-1.5 text-left text-xs shadow-lg">
                                          <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#919eab]">
                                            Move to
                                          </p>
                                          {GROUPS.map((target) => (
                                            <button
                                              key={target.status}
                                              type="button"
                                              onClick={() =>
                                                void handleQuickStatusChange(
                                                  task,
                                                  target.status
                                                )
                                              }
                                              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium transition hover:bg-[#f4f6f8] ${
                                                task.status === target.status
                                                  ? "text-[#007867]"
                                                  : "text-[#1c252e]"
                                              }`}
                                            >
                                              <span
                                                className={`h-2 w-2 rounded-full ${target.barClass}`}
                                              />
                                              <span className="flex-1">
                                                {target.label}
                                              </span>
                                              {task.status === target.status ? (
                                                <span>✓</span>
                                              ) : null}
                                            </button>
                                          ))}
                                        </div>
                                      ) : null}
                                    </td>
                                  </tr>

                                  {imagesOpen && token ? (
                                    <tr className="bg-[#f9fafb]">
                                      <td
                                        colSpan={5}
                                        className="px-5 py-3 sm:px-7"
                                      >
                                        <TaskImageGallery
                                          token={token}
                                          taskId={task.id}
                                          canUpload={canWriteTasks}
                                          canDelete={canDeleteTasks}
                                          compact
                                        />
                                      </td>
                                    </tr>
                                  ) : null}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )
                  ) : null}
                </section>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2 lg:grid-cols-3 sm:p-7">
            {filteredTasks.map((task) => (
              <article
                key={task.id}
                className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs transition hover:-translate-y-0.5 hover:border-[#00a76f]/40 hover:shadow-md"
              >
                <span
                  className={`h-1 w-full ${PRIORITY_STRIPE[task.priority]}`}
                  aria-hidden="true"
                />
                <div className="flex flex-1 flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge status={task.status} />
                      <PriorityBadge priority={task.priority} />
                    </div>
                    <h2 className="mt-3.5 text-base font-semibold leading-snug text-[#1c252e]">
                      <button
                        type="button"
                        onClick={() => setViewingTask(task)}
                        className="text-left transition hover:text-[#007867]"
                      >
                        {task.title}
                      </button>
                    </h2>

                    {token ? (
                      <div className="mt-3">
                        <TaskImageGallery
                          token={token}
                          taskId={task.id}
                          canUpload={canWriteTasks}
                          canDelete={canDeleteTasks}
                          compact
                          hideWhenEmpty
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <UserAvatar
                        name={user?.full_name ?? task.assigned_to}
                        seed={task.assigned_to}
                        size="sm"
                      />
                      <span className="truncate text-xs font-medium text-[#637381]">
                        {task.assigned_to}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewingTask(task)}
                        title="View task"
                        aria-label={`View ${task.title}`}
                        className="rounded-md p-1 text-[#637381] hover:bg-slate-100 hover:text-[#007867]"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      {canWriteTasks ? (
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(task)}
                          aria-label={`Edit ${task.title}`}
                          className="rounded-md p-1 text-[#637381] hover:bg-slate-100 hover:text-[#1c252e]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                      {canDeleteTasks ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteTask(task)}
                          aria-label={`Delete ${task.title}`}
                          className="rounded-md p-1 text-[#637381] hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void handleCopyId(task.id)}
                        title={`Copy ID: ${task.id}`}
                        aria-label={`Copy task ID for ${task.title}`}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-[#637381] transition hover:bg-slate-100 hover:text-[#1c252e]"
                      >
                        {copiedTaskId === task.id ? (
                          <>
                            <Check className="h-3 w-3 text-[#00a76f]" />
                            <span className="text-[#007867]">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>{task.id.slice(0, 8)}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {!loading && data && data.tasks.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-[#f9fafb] px-5 py-3 text-xs text-[#637381] sm:px-7">
            <span>
              Showing{" "}
              <strong className="text-[#1c252e]">{filteredTasks.length}</strong>{" "}
              of{" "}
              <strong className="text-[#1c252e]">{data.tasks.length}</strong>{" "}
              assigned tasks
            </span>
            <span>
              {canWriteTasks && canDeleteTasks
                ? "Permissions: tasks read, write & delete"
                : canWriteTasks
                  ? "Permissions: tasks read & write"
                  : "Permissions: view assigned tasks only"}
            </span>
          </div>
        ) : null}
      </div>

      {/* Live RBAC Probe Card */}
      <section className="app-surface rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-200/70">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#1c252e]">
                Role-Based Access Check (POST /tasks)
              </h2>
              <p className="mt-0.5 text-sm text-[#637381]">
                {canWriteTasks ? (
                  <>
                    Your role grants{" "}
                    <code className="font-mono text-xs text-[#007867]">
                      tasks:write
                    </code>
                    , so creating tasks via{" "}
                    <code className="font-mono text-xs text-[#1c252e]">
                      POST /tasks
                    </code>{" "}
                    is permitted.
                  </>
                ) : (
                  <>
                    Verify live against the Rust API that roles without{" "}
                    <code className="font-mono text-xs text-[#1c252e]">
                      tasks:write
                    </code>{" "}
                    receive{" "}
                    <span className="font-semibold text-[#1c252e]">
                      403 Forbidden
                    </span>
                    .
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRbacCreateAttempt}
            disabled={rbacTesting}
            className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60"
          >
            {rbacTesting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : null}
            <span>Attempt to Create Task</span>
          </button>
        </div>

        {rbacResult ? (
          <div className="mt-4">
            <AlertBanner
              variant={rbacResult.variant}
              title={rbacResult.title}
              message={rbacResult.message}
              onDismiss={() => setRbacResult(null)}
            />
          </div>
        ) : null}
      </section>

      {viewingTask && token ? (
        <TaskViewModal
          task={{
            id: viewingTask.id,
            title: viewingTask.title,
            status: viewingTask.status,
            priority: viewingTask.priority,
            assigneeName:
              usersByEmail.get(viewingTask.assigned_to)?.full_name ??
              (user?.email === viewingTask.assigned_to ? user.full_name : null),
            assigneeEmail: viewingTask.assigned_to,
          }}
          token={token}
          canEdit={canWriteTasks}
          canUploadImages={canWriteTasks}
          canDeleteImages={canDeleteTasks}
          onClose={() => setViewingTask(null)}
          onEdit={() => {
            const target = viewingTask;
            setViewingTask(null);
            handleOpenEdit(target);
          }}
        />
      ) : null}

      {modalMode && canWriteTasks ? (
        <TaskModal
          key={
            modalMode === "edit"
              ? (editingTask?.id ?? "edit")
              : `create-${createInitialStatus}`
          }
          mode={modalMode}
          initialTask={editingTask}
          initialStatus={createInitialStatus}
          users={assignableUsers}
          token={token}
          canUploadImages={canWriteTasks}
          canDeleteImages={canDeleteTasks}
          submitting={submittingModal}
          onClose={handleCloseModal}
          onCreate={handleCreateTask}
          onUpdate={handleUpdateTask}
        />
      ) : null}
    </div>
  );
}

function TasksRouteView() {
  const { user } = useAuth();
  if (hasAnyAdminPermission(user)) {
    return (
      <AdminShell>
        <StaffTasksContent />
      </AdminShell>
    );
  }
  return <StaffTasksContent />;
}

export default function TasksPage() {
  return (
    <AuthGuard>
      <TasksRouteView />
    </AuthGuard>
  );
}
