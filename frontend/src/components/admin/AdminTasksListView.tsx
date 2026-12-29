"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  ListTodo,
  Loader2,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AlertBanner } from "@/components/AlertBanner";
import { EmptyState } from "@/components/EmptyState";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { TaskViewModal } from "@/components/TaskViewModal";
import { AvatarCircle } from "@/components/admin/AvatarCircle";
import { TaskModal } from "@/components/admin/TaskModal";
import { useAuth } from "@/context/AuthContext";
import { uploadTaskImage } from "@/lib/api/attachments";
import { ApiError } from "@/lib/api/client";
import {
  assignTasks,
  createTask,
  deleteTask,
  listAllTasks,
  updateTask,
} from "@/lib/api/tasks";
import { listUsers } from "@/lib/api/users";
import { hasPermission } from "@/lib/permissions";
import type {
  CreateTaskRequest,
  TaskDetail,
  TaskPriority,
  TaskStatus,
  UpdateTaskRequest,
  UserSummary,
} from "@/types/api";

type ViewTab = "all" | "unassigned";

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

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function formatRelative(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "just now";
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? "" : "s"} ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} day${diffDay === 1 ? "" : "s"} ago`;
}

export function AdminTasksListView() {
  const { token, user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const canWriteTasks = hasPermission(user, "tasks", "write");
  const canDeleteTasks = hasPermission(user, "tasks", "delete");
  const canReadUsers = hasPermission(user, "users", "read");

  const [tasks, setTasks] = useState<TaskDetail[]>([]);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [activeTab, setActiveTab] = useState<ViewTab>("all");
  const [priorityFilter, setPriorityFilter] = useState<"all" | TaskPriority>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<TaskStatus, boolean>>({
    todo: false,
    in_progress: false,
    done: false,
  });

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkAssigneeId, setBulkAssigneeId] = useState<string>("");
  const [assigning, setAssigning] = useState(false);

  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(
    searchParams.get("new") === "1" ? "create" : null
  );
  const [createInitialStatus, setCreateInitialStatus] =
    useState<TaskStatus>("todo");
  const [editingTask, setEditingTask] = useState<TaskDetail | null>(null);
  const [viewingTaskId, setViewingTaskId] = useState<string | null>(null);
  const [submittingModal, setSubmittingModal] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = useCallback(
    async (isRefresh: boolean) => {
      if (!token) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [tasksRes, usersRes] = await Promise.all([
          listAllTasks(token),
          canReadUsers ? listUsers(token) : Promise.resolve({ users: [] }),
        ]);
        setTasks(tasksRes.tasks);
        setUsers(usersRes.users);
        setBulkAssigneeId((prev) => {
          if (prev && usersRes.users.some((u) => u.id === prev)) return prev;
          const staff = usersRes.users.find((u) => u.role === "staff");
          return staff?.id ?? usersRes.users[0]?.id ?? "";
        });
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : "Failed to load tasks."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, canReadUsers]
  );

  useEffect(() => {
    if (!token) return;
    let active = true;
    Promise.all([
      listAllTasks(token),
      canReadUsers ? listUsers(token) : Promise.resolve({ users: [] }),
    ])
      .then(([tasksRes, usersRes]) => {
        if (!active) return;
        setTasks(tasksRes.tasks);
        setUsers(usersRes.users);
        setBulkAssigneeId((prev) => {
          if (prev && usersRes.users.some((u) => u.id === prev)) return prev;
          const staff = usersRes.users.find((u) => u.role === "staff");
          return staff?.id ?? usersRes.users[0]?.id ?? "";
        });
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError ? err.message : "Failed to load tasks."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, canReadUsers]);

  const usersById = useMemo(
    () => new Map(users.map((u) => [u.id, u])),
    [users]
  );

  const viewingTask = useMemo(
    () =>
      viewingTaskId
        ? (tasks.find((t) => t.id === viewingTaskId) ?? null)
        : null,
    [tasks, viewingTaskId]
  );

  const metaTimestamps = useMemo(() => {
    if (tasks.length === 0) return null;
    let earliest = tasks[0].created_at;
    let latest = tasks[0].updated_at;
    for (const t of tasks) {
      if (t.created_at < earliest) earliest = t.created_at;
      if (t.updated_at > latest) latest = t.updated_at;
    }
    return { earliest, latest };
  }, [tasks]);

  const unassignedCount = useMemo(
    () => tasks.filter((t) => t.assigned_to_id === null).length,
    [tasks]
  );

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((task) => {
      if (activeTab === "unassigned" && task.assigned_to_id !== null) {
        return false;
      }
      if (priorityFilter !== "all" && task.priority !== priorityFilter) {
        return false;
      }
      if (q) {
        const assigneeName = task.assigned_to_id
          ? (usersById.get(task.assigned_to_id)?.full_name ?? "")
          : "";
        const hay =
          `${task.title} ${task.description} ${task.assigned_to ?? ""} ${assigneeName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, activeTab, priorityFilter, searchQuery, usersById]);

  const groupedTasks = useMemo(() => {
    const map: Record<TaskStatus, TaskDetail[]> = {
      todo: [],
      in_progress: [],
      done: [],
    };
    const priorityRank: Record<TaskPriority, number> = {
      high: 1,
      medium: 2,
      low: 3,
    };
    for (const task of filteredTasks) {
      map[task.status].push(task);
    }
    for (const status of Object.keys(map) as TaskStatus[]) {
      map[status].sort(
        (a, b) =>
          priorityRank[a.priority] - priorityRank[b.priority] ||
          a.created_at.localeCompare(b.created_at)
      );
    }
    return map;
  }, [filteredTasks]);

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleToggleGroup = (groupItems: TaskDetail[]) => {
    if (groupItems.length === 0) return;
    const allChecked = groupItems.every((t) => selectedIds.includes(t.id));
    const groupIds = new Set(groupItems.map((t) => t.id));
    if (allChecked) {
      setSelectedIds((prev) => prev.filter((id) => !groupIds.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...groupIds])));
    }
  };

  const handleOpenCreate = (status: TaskStatus = "todo") => {
    setEditingTask(null);
    setCreateInitialStatus(status);
    setModalMode("create");
  };

  const handleCloseModal = () => {
    setModalMode(null);
    setEditingTask(null);
    if (searchParams.get("new") === "1") {
      router.replace("/admin/tasks");
    }
  };

  const handleCreateTask = async (
    payload: CreateTaskRequest,
    files: File[]
  ) => {
    if (!token) return;
    setSubmittingModal(true);
    setError(null);
    setSuccess(null);
    try {
      const created = await createTask(token, payload);
      let uploadedCount = 0;
      const failedNames: string[] = [];
      for (const file of files) {
        try {
          await uploadTaskImage(token, created.id, file);
          uploadedCount += 1;
        } catch {
          failedNames.push(file.name);
        }
      }
      const createdWithCount: TaskDetail = {
        ...created,
        attachment_count: uploadedCount,
      };
      setTasks((prev) => [...prev, createdWithCount]);
      if (failedNames.length > 0) {
        setError(
          `Task "${created.title}" created, but failed to upload: ${failedNames.join(", ")}.`
        );
      } else {
        setSuccess(
          uploadedCount > 0
            ? `Created task "${created.title}" with ${uploadedCount} image${uploadedCount === 1 ? "" : "s"}.`
            : `Created task "${created.title}".`
        );
      }
      handleCloseModal();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to create task."
      );
    } finally {
      setSubmittingModal(false);
    }
  };

  const handleAttachmentCountChange = (taskId: string, count: number) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId ? { ...t, attachment_count: count } : t
      )
    );
  };

  const handleUpdateTask = async (
    taskId: string,
    payload: UpdateTaskRequest
  ) => {
    if (!token) return;
    setSubmittingModal(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await updateTask(token, taskId, payload);
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setSuccess(
        `Updated "${updated.title}". Affected Redis cache keys invalidated.`
      );
      handleCloseModal();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to update task."
      );
    } finally {
      setSubmittingModal(false);
    }
  };

  const handleQuickStatusChange = async (
    task: TaskDetail,
    status: TaskStatus
  ) => {
    setOpenMenuId(null);
    if (!token || task.status === status) return;
    setError(null);
    setSuccess(null);
    try {
      const updated = await updateTask(token, task.id, { status });
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      const label = GROUPS.find((g) => g.status === status)?.label ?? status;
      setSuccess(
        `Moved "${updated.title}" to ${label}. Redis cache invalidated.`
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to update status."
      );
    }
  };

  const handleDeleteTask = async (task: TaskDetail) => {
    if (!token) return;
    setError(null);
    setSuccess(null);
    try {
      await deleteTask(token, task.id);
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      setSelectedIds((prev) => prev.filter((id) => id !== task.id));
      setSuccess(`Deleted task "${task.title}". Redis caches invalidated.`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete task."
      );
    }
  };

  const handleBulkAssign = async () => {
    if (!token || selectedIds.length === 0 || !bulkAssigneeId) return;
    setAssigning(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await assignTasks(token, {
        task_ids: selectedIds,
        assignee_id: bulkAssigneeId,
      });
      setSelectedIds([]);
      setSuccess(
        `${res.message} Invalidated Redis cache for ${res.invalidated_user_ids.length} user(s).`
      );
      await loadData(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to assign tasks."
      );
    } finally {
      setAssigning(false);
    }
  };

  const visibleAvatars = users.slice(0, 3);
  const extraAvatarCount = Math.max(0, users.length - visibleAvatars.length);

  return (
    <div className="space-y-4">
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
        {/* Editorial Project Header */}
        <div className="px-5 pt-6 pb-5 sm:px-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#637381]">
                <Clock className="h-3.5 w-3.5 text-[#919eab]" aria-hidden="true" />
                {metaTimestamps ? (
                  <span>
                    Created {formatShortDate(metaTimestamps.earliest)} &bull; Last
                    modified {formatRelative(metaTimestamps.latest)}
                  </span>
                ) : (
                  <span>Live task workspace backed by PostgreSQL</span>
                )}
              </div>

              <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-[#1c252e] sm:text-3xl">
                Task Workspace
              </h1>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-[#637381]">
                Create, organize, and assign team tasks across statuses. Every
                assignment or edit automatically invalidates affected Redis
                caches.
              </p>
            </div>

            <div className="flex flex-col items-end justify-between gap-5 self-stretch">
              {canWriteTasks ? (
                <button
                  type="button"
                  onClick={() => handleOpenCreate("todo")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-[#1c252e] shadow-[0_1px_2px_rgba(28,37,46,0.06)] transition hover:border-slate-300 hover:bg-[#f9fafb]"
                >
                  <Plus className="h-4 w-4 text-[#637381]" aria-hidden="true" />
                  <span>New Task</span>
                </button>
              ) : null}

              <div className="flex items-center">
                <div className="flex -space-x-2">
                  {visibleAvatars.map((u) => (
                    <div
                      key={u.id}
                      title={`${u.full_name} (${u.role})`}
                      className="rounded-full ring-2 ring-white"
                    >
                      <AvatarCircle label={u.full_name} size="md" />
                    </div>
                  ))}
                  {extraAvatarCount > 0 ? (
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-[#637381] ring-2 ring-white">
                      +{extraAvatarCount}
                    </span>
                  ) : null}
                </div>
                {canReadUsers ? (
                  <Link
                    href="/admin/users"
                    title="Manage team members & roles"
                    aria-label="Manage team members and roles"
                    className="ml-2 inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-[#f4f6f8] text-[#637381] transition hover:border-[#00a76f] hover:bg-[#00a76f]/10 hover:text-[#007867]"
                  >
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* Clean Icon Tab Bar + Inline Search */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-slate-200/80 px-5 sm:px-7">
          <div className="flex items-center gap-6 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab("all")}
              className={`relative inline-flex shrink-0 items-center gap-2 py-3.5 text-sm font-semibold transition ${
                activeTab === "all"
                  ? "text-[#007867]"
                  : "text-[#637381] hover:text-[#1c252e]"
              }`}
            >
              <ListTodo className="h-4 w-4" aria-hidden="true" />
              <span>Tasks</span>
              {activeTab === "all" ? (
                <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-t bg-[#00a76f]" />
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("unassigned")}
              className={`relative inline-flex shrink-0 items-center gap-2 py-3.5 text-sm font-semibold transition ${
                activeTab === "unassigned"
                  ? "text-[#007867]"
                  : "text-[#637381] hover:text-[#1c252e]"
              }`}
            >
              <UserCheck className="h-4 w-4" aria-hidden="true" />
              <span>Unassigned</span>
              <span className="tabular-nums rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-[#637381]">
                {unassignedCount}
              </span>
              {activeTab === "unassigned" ? (
                <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-t bg-[#00a76f]" />
              ) : null}
            </button>

            {canReadUsers ? (
              <Link
                href="/admin/users"
                className="relative inline-flex shrink-0 items-center gap-2 py-3.5 text-sm font-semibold text-[#637381] transition hover:text-[#1c252e]"
              >
                <Users className="h-4 w-4" aria-hidden="true" />
                <span>Members</span>
                <span className="tabular-nums rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-[#637381]">
                  {users.length}
                </span>
              </Link>
            ) : null}
          </div>

          <div className="flex items-center gap-2 py-2">
            {searchOpen || searchQuery ? (
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#919eab]"
                  aria-hidden="true"
                />
                <input
                  id="task-list-search"
                  name="task-list-search"
                  type="search"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tasks..."
                  className="w-44 rounded-lg border border-slate-200 bg-[#f9fafb] py-1.5 pl-8 pr-7 text-xs text-[#1c252e] outline-none transition focus:border-[#00a76f] focus:bg-white sm:w-56"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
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
              id="task-priority-filter"
              name="task-priority-filter"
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

            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={loading || refreshing}
              title="Refresh tasks"
              aria-label="Refresh tasks"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#637381] transition hover:bg-[#f4f6f8] hover:text-[#1c252e] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/* Contextual Bulk Assign Bar */}
        {canWriteTasks && canReadUsers && selectedIds.length > 0 ? (
          <div className="flex flex-col gap-3 border-b border-violet-200/80 bg-[#f4f0ff] px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#5925dc]">
              <span>
                {selectedIds.length} task{selectedIds.length === 1 ? "" : "s"}{" "}
                selected
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="rounded px-1.5 py-0.5 text-xs font-medium text-[#6941c6] hover:bg-white/70"
              >
                Clear
              </button>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <select
                id="bulk-assignee-select"
                name="bulk-assignee-select"
                aria-label="Bulk assignee"
                value={bulkAssigneeId}
                onChange={(e) => setBulkAssigneeId(e.target.value)}
                className="w-full rounded-lg border border-violet-200 bg-white px-3 py-1.5 text-xs font-medium text-[#1c252e] outline-none focus:border-[#5925dc] sm:w-72"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name} · {u.role} ({u.email})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleBulkAssign()}
                disabled={assigning || !bulkAssigneeId}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1c252e] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#00a76f] disabled:opacity-60 sm:w-auto"
              >
                {assigning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Assign selected</span>
              </button>
            </div>
          </div>
        ) : null}

        {/* Grouped Collapsible Sections */}
        {loading ? (
          <div className="p-8">
            <LoadingSpinner label="Loading tasks from PostgreSQL API..." />
          </div>
        ) : filteredTasks.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching tasks"
              description={
                tasks.length === 0
                  ? "Create your first task using the + New Task button."
                  : "Try clearing the search query, priority filter, or switching tabs."
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-200/80">
            {GROUPS.map((group) => {
              const items = groupedTasks[group.status];
              const isCollapsed = collapsed[group.status];
              const allChecked =
                items.length > 0 &&
                items.every((t) => selectedIds.includes(t.id));

              return (
                <section key={group.status}>
                  {/* Group Header Bar */}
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
                              <th className="w-12 py-2.5 pl-5 pr-2 sm:pl-7">
                                {canWriteTasks && canReadUsers ? (
                                  <input
                                    type="checkbox"
                                    checked={allChecked}
                                    onChange={() => handleToggleGroup(items)}
                                    aria-label={`Select all ${group.label} tasks`}
                                    className="h-4 w-4 rounded border-slate-300 text-[#5925dc] focus:ring-[#5925dc]"
                                  />
                                ) : null}
                              </th>
                              <th className="px-3 py-2.5 font-medium">
                                Task name
                              </th>
                              <th className="w-32 px-3 py-2.5 font-medium">
                                Updated
                              </th>
                              <th className="w-52 px-3 py-2.5 font-medium">
                                Assignee
                              </th>
                              <th className="w-32 px-3 py-2.5 font-medium">
                                Priority
                              </th>
                              <th className="w-28 py-2.5 pl-2 pr-5 sm:pr-7" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {items.map((task) => {
                              const checked = selectedIds.includes(task.id);
                              const assignee = task.assigned_to_id
                                ? usersById.get(task.assigned_to_id)
                                : undefined;

                              return (
                                <tr
                                  key={task.id}
                                  className={`group relative transition ${
                                    checked
                                      ? "bg-[#f4f0ff]"
                                      : "bg-white hover:bg-[#f9fafb]"
                                  }`}
                                >
                                  <td className="py-3.5 pl-5 pr-2 sm:pl-7">
                                    {canWriteTasks && canReadUsers ? (
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          handleToggleSelect(task.id)
                                        }
                                        aria-label={`Select task ${task.title}`}
                                        className="h-4 w-4 rounded border-slate-300 text-[#5925dc] focus:ring-[#5925dc]"
                                      />
                                    ) : null}
                                  </td>

                                  <td className="px-3 py-3.5">
                                    <button
                                      type="button"
                                      onClick={() => setViewingTaskId(task.id)}
                                      title={task.description || task.title}
                                      className="inline-flex flex-wrap items-center gap-2 text-left font-medium text-[#1c252e] transition hover:text-[#007867]"
                                    >
                                      <span>{task.title}</span>
                                      {(task.attachment_count ?? 0) > 0 ? (
                                        <span
                                          className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-[#637381]"
                                          title={`${task.attachment_count} attached image${task.attachment_count === 1 ? "" : "s"}`}
                                        >
                                          <Paperclip
                                            className="h-3 w-3"
                                            aria-hidden="true"
                                          />
                                          {task.attachment_count}
                                        </span>
                                      ) : null}
                                    </button>
                                  </td>

                                  <td className="tabular-nums px-3 py-3.5 whitespace-nowrap text-xs text-[#637381]">
                                    {formatShortDate(task.updated_at)}
                                  </td>

                                  <td className="px-3 py-3.5 whitespace-nowrap text-sm text-[#454f5b]">
                                    {assignee ? (
                                      <span>{assignee.full_name}</span>
                                    ) : task.assigned_to ? (
                                      <span>{task.assigned_to}</span>
                                    ) : (
                                      <span className="text-xs italic text-[#919eab]">
                                        Unassigned
                                      </span>
                                    )}
                                  </td>

                                  <td className="px-3 py-3.5 whitespace-nowrap">
                                    <span
                                      className={`inline-flex min-w-[74px] items-center justify-center rounded-md px-2.5 py-1 text-[11px] font-bold tracking-wide ${PRIORITY_PILL[task.priority].className}`}
                                    >
                                      {PRIORITY_PILL[task.priority].label}
                                    </span>
                                  </td>

                                  <td className="relative py-3.5 pl-2 pr-5 text-right whitespace-nowrap sm:pr-7">
                                    <div className="inline-flex items-center gap-0.5 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                                      <button
                                        type="button"
                                        onClick={() => setViewingTaskId(task.id)}
                                        title="View task"
                                        aria-label={`View ${task.title}`}
                                        className="rounded-md p-1 text-[#637381] hover:bg-slate-200/70 hover:text-[#007867]"
                                      >
                                        <Eye
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                      </button>
                                      {canWriteTasks ? (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditingTask(task);
                                              setModalMode("edit");
                                            }}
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
                                                prev === task.id ? null : task.id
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
                                          onClick={() => void handleDeleteTask(task)}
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
        )}

        {/* Footer Summary */}
        {!loading && filteredTasks.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-[#f9fafb] px-5 py-3 text-xs text-[#637381] sm:px-7">
            <span>
              Showing{" "}
              <strong className="text-[#1c252e]">{filteredTasks.length}</strong>{" "}
              of <strong className="text-[#1c252e]">{tasks.length}</strong> tasks
            </span>
            <span>PostgreSQL source of truth · Redis invalidated on updates</span>
          </div>
        ) : null}
      </div>

      {viewingTask && token ? (
        <TaskViewModal
          task={{
            id: viewingTask.id,
            title: viewingTask.title,
            description: viewingTask.description,
            status: viewingTask.status,
            priority: viewingTask.priority,
            assigneeName: viewingTask.assigned_to_id
              ? (usersById.get(viewingTask.assigned_to_id)?.full_name ?? null)
              : null,
            assigneeEmail: viewingTask.assigned_to,
            createdAt: viewingTask.created_at,
            updatedAt: viewingTask.updated_at,
            attachmentCount: viewingTask.attachment_count ?? 0,
          }}
          token={token}
          canEdit={canWriteTasks}
          canUploadImages={canWriteTasks}
          canDeleteImages={canDeleteTasks}
          onClose={() => setViewingTaskId(null)}
          onEdit={() => {
            const target = viewingTask;
            setViewingTaskId(null);
            setEditingTask(target);
            setModalMode("edit");
          }}
          onAttachmentCountChange={handleAttachmentCountChange}
        />
      ) : null}

      {modalMode ? (
        <TaskModal
          key={
            modalMode === "edit"
              ? (editingTask?.id ?? "edit")
              : `create-${createInitialStatus}`
          }
          mode={modalMode}
          initialTask={editingTask}
          initialStatus={createInitialStatus}
          users={users}
          token={token}
          canUploadImages={canWriteTasks}
          canDeleteImages={canDeleteTasks}
          readOnly={modalMode === "edit" && !canWriteTasks}
          submitting={submittingModal}
          onClose={handleCloseModal}
          onCreate={handleCreateTask}
          onUpdate={handleUpdateTask}
          onAttachmentCountChange={handleAttachmentCountChange}
        />
      ) : null}
    </div>
  );
}
