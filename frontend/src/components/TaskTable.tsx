"use client";

import { useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { PriorityBadge } from "@/components/PriorityBadge";
import { UserAvatar } from "@/components/UserAvatar";
import type { TaskDetail, TaskStatus, TeamMember } from "@/types/api";

interface TaskTableProps {
  tasks: TaskDetail[];
  users: TeamMember[];
  selectedIds: string[];
  onToggleSelect: (taskId: string) => void;
  onToggleSelectAll: () => void;
  onQuickStatusChange: (taskId: string, status: TaskStatus) => Promise<void>;
  onEditTask: (task: TaskDetail) => void;
}

const STATUS_SELECT_STYLE: Record<TaskStatus, string> = {
  todo: "border-slate-200 bg-slate-100/90 text-slate-700",
  in_progress: "border-sky-200 bg-sky-50 text-sky-700",
  done: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

export function TaskTable({
  tasks,
  users,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onQuickStatusChange,
  onEditTask,
}: TaskTableProps) {
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  if (tasks.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          title="No matching tasks"
          description="Create a new task or adjust your filters to view existing items."
        />
      </div>
    );
  }

  const usersById = new Map(users.map((u) => [u.id, u]));
  const allSelected =
    tasks.length > 0 && tasks.every((t) => selectedIds.includes(t.id));

  const handleStatusChange = async (taskId: string, status: TaskStatus) => {
    setUpdatingId(taskId);
    try {
      await onQuickStatusChange(taskId, status);
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="w-11 px-4 py-3">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={onToggleSelectAll}
                aria-label="Select all visible tasks"
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
            </th>
            <th className="px-4 py-3">Task</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Priority</th>
            <th className="px-4 py-3">Assignee</th>
            <th className="px-4 py-3 text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {tasks.map((task) => {
            const checked = selectedIds.includes(task.id);
            const assignee = task.assigned_to_id
              ? usersById.get(task.assigned_to_id)
              : undefined;
            const busy = updatingId === task.id;

            return (
              <tr
                key={task.id}
                onClick={() => onToggleSelect(task.id)}
                className={`cursor-pointer transition ${
                  checked ? "bg-indigo-50/60" : "hover:bg-slate-50/80"
                }`}
              >
                <td
                  className="px-4 py-3.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleSelect(task.id)}
                    aria-label={`Select task ${task.title}`}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                </td>

                <td className="px-4 py-3.5">
                  <p className="font-semibold text-slate-900">{task.title}</p>
                  {task.description ? (
                    <p className="mt-0.5 line-clamp-1 max-w-md text-xs text-slate-500">
                      {task.description}
                    </p>
                  ) : null}
                </td>

                <td
                  className="px-4 py-3.5 whitespace-nowrap"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label={`Status for ${task.title}`}
                      value={task.status}
                      disabled={busy}
                      onChange={(e) =>
                        void handleStatusChange(
                          task.id,
                          e.target.value as TaskStatus
                        )
                      }
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium outline-none transition focus:ring-2 focus:ring-indigo-100 disabled:opacity-60 ${STATUS_SELECT_STYLE[task.status]}`}
                    >
                      <option value="todo">To Do</option>
                      <option value="in_progress">In Progress</option>
                      <option value="done">Done</option>
                    </select>
                    {busy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                    ) : null}
                  </div>
                </td>

                <td className="px-4 py-3.5 whitespace-nowrap">
                  <PriorityBadge priority={task.priority} />
                </td>

                <td className="px-4 py-3.5 whitespace-nowrap">
                  {task.assigned_to ? (
                    <div className="flex items-center gap-2">
                      <UserAvatar
                        name={assignee?.full_name ?? task.assigned_to}
                        seed={task.assigned_to}
                        size="sm"
                      />
                      <div className="leading-tight">
                        <p className="text-xs font-medium text-slate-800">
                          {assignee?.full_name ?? task.assigned_to}
                        </p>
                        {assignee ? (
                          <p className="text-[11px] text-slate-400">
                            {assignee.email}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs italic text-slate-400">
                      Unassigned
                    </span>
                  )}
                </td>

                <td
                  className="px-4 py-3.5 text-right whitespace-nowrap"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onEditTask(task)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
