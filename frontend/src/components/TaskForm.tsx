"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Plus } from "lucide-react";
import { AlertBanner } from "@/components/AlertBanner";
import { ApiError } from "@/lib/api/client";
import type {
  CreateTaskRequest,
  TaskPriority,
  TaskStatus,
  TeamMember,
} from "@/types/api";

interface TaskFormProps {
  users: TeamMember[];
  onSubmit: (payload: CreateTaskRequest) => Promise<void>;
  onCancel?: () => void;
  submitting: boolean;
}

export function TaskForm({
  users,
  onSubmit,
  onCancel,
  submitting,
}: TaskFormProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<TaskStatus>("todo");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [assignedToId, setAssignedToId] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setValidationError("Task title is required.");
      return;
    }

    setValidationError(null);
    try {
      await onSubmit({
        title: trimmed,
        description: description.trim(),
        status,
        priority,
        ...(assignedToId ? { assigned_to_id: assignedToId } : {}),
      });
      setTitle("");
      setDescription("");
      setStatus("todo");
      setPriority("medium");
      setAssignedToId("");
    } catch (err) {
      setValidationError(
        err instanceof ApiError ? err.message : "Failed to create task."
      );
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {validationError ? (
        <AlertBanner
          variant="error"
          message={validationError}
          onDismiss={() => setValidationError(null)}
        />
      ) : null}

      <div>
        <label
          htmlFor="task-title"
          className="block text-sm font-medium text-slate-700"
        >
          Title
        </label>
        <input
          id="task-title"
          type="text"
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g., Audit JWT verification middleware"
          maxLength={160}
          className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
        />
      </div>

      <div>
        <label
          htmlFor="task-description"
          className="block text-sm font-medium text-slate-700"
        >
          Description
        </label>
        <textarea
          id="task-description"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Optional details or acceptance criteria"
          maxLength={2000}
          className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="task-status"
            className="block text-sm font-medium text-slate-700"
          >
            Status
          </label>
          <select
            id="task-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as TaskStatus)}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
          >
            <option value="todo">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="done">Done</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="task-priority"
            className="block text-sm font-medium text-slate-700"
          >
            Priority
          </label>
          <select
            id="task-priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
          >
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
      </div>

      <div>
        <label
          htmlFor="task-assignee"
          className="block text-sm font-medium text-slate-700"
        >
          Assign to{" "}
          <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <select
          id="task-assignee"
          value={assignedToId}
          onChange={(e) => setAssignedToId(e.target.value)}
          className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
        >
          <option value="">Unassigned</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name} ({u.email}) — {u.role}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
          >
            Cancel
          </button>
        ) : null}
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Plus className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{submitting ? "Creating..." : "Create Task"}</span>
        </button>
      </div>
    </form>
  );
}
