"use client";

import { useRef, useState, type FormEvent } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import { TaskImageGallery } from "@/components/TaskImageGallery";
import type {
  CreateTaskRequest,
  TaskDetail,
  TaskPriority,
  TaskStatus,
  UpdateTaskRequest,
  UserSummary,
} from "@/types/api";

const ALLOWED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES_PER_TASK = 10;

interface TaskModalProps {
  mode: "create" | "edit";
  initialTask?: TaskDetail | null;
  initialStatus?: TaskStatus;
  users: UserSummary[];
  token?: string | null;
  canUploadImages?: boolean;
  canDeleteImages?: boolean;
  readOnly?: boolean;
  submitting: boolean;
  onClose: () => void;
  onCreate: (payload: CreateTaskRequest, files: File[]) => Promise<void>;
  onUpdate: (taskId: string, payload: UpdateTaskRequest) => Promise<void>;
  onAttachmentCountChange?: (taskId: string, count: number) => void;
}

export function TaskModal({
  mode,
  initialTask,
  initialStatus,
  users,
  token,
  canUploadImages = false,
  canDeleteImages = false,
  readOnly = false,
  submitting,
  onClose,
  onCreate,
  onUpdate,
  onAttachmentCountChange,
}: TaskModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(initialTask?.title ?? "");
  const [description, setDescription] = useState(
    initialTask?.description ?? ""
  );
  const [status, setStatus] = useState<TaskStatus>(
    initialTask?.status ?? initialStatus ?? "todo"
  );
  const [priority, setPriority] = useState<TaskPriority>(
    initialTask?.priority ?? "medium"
  );
  const [assigneeId, setAssigneeId] = useState(
    initialTask?.assigned_to_id ?? ""
  );
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleQueueFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setFileError(null);
    const next = [...pendingFiles];
    for (const file of Array.from(fileList)) {
      if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
        setFileError(
          `"${file.name}" is unsupported. Use PNG, JPEG, WebP, or GIF.`
        );
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        setFileError(`"${file.name}" exceeds the 5 MB limit.`);
        continue;
      }
      if (next.length >= MAX_IMAGES_PER_TASK) {
        setFileError(`Maximum ${MAX_IMAGES_PER_TASK} images per task.`);
        break;
      }
      next.push(file);
    }
    setPendingFiles(next);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (readOnly) {
      onClose();
      return;
    }
    const trimmed = title.trim();
    if (!trimmed) {
      setValidationError("Task title is required.");
      return;
    }
    setValidationError(null);

    if (mode === "create") {
      await onCreate(
        {
          title: trimmed,
          description: description.trim(),
          status,
          priority,
          assigned_to_id: assigneeId || undefined,
        },
        pendingFiles
      );
    } else if (initialTask) {
      const payload: UpdateTaskRequest = {
        title: trimmed,
        description: description.trim(),
        status,
        priority,
      };
      if (assigneeId) {
        payload.assigned_to_id = assigneeId;
      } else if (initialTask.assigned_to_id) {
        payload.clear_assignee = true;
      }
      await onUpdate(initialTask.id, payload);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1c252e]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="task-modal-title"
              className="text-lg font-bold text-[#1c252e]"
            >
              {mode === "create"
                ? "Create new task"
                : readOnly
                  ? "Task details"
                  : "Edit task"}
            </h2>
            <p className="mt-0.5 text-xs text-[#637381]">
              {mode === "create"
                ? "Saved to PostgreSQL. Assigning a user automatically invalidates their Redis cache."
                : readOnly
                  ? "Read-only view — your role does not include tasks:write permission."
                  : "Changes commit in PostgreSQL and invalidate affected assignee cache keys."}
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
          <div>
            <label
              htmlFor="modal-task-title"
              className="block text-sm font-medium text-[#1c252e]"
            >
              Title
            </label>
            <input
              id="modal-task-title"
              type="text"
              autoFocus={!readOnly}
              disabled={readOnly}
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Audit JWT verification middleware"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-[#1c252e] outline-none transition focus:border-[#00a76f] focus:ring-2 focus:ring-[#00a76f]/15 disabled:bg-slate-50 disabled:text-[#637381]"
            />
            {validationError ? (
              <p className="mt-1 text-xs text-rose-600">{validationError}</p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="modal-task-description"
              className="block text-sm font-medium text-[#1c252e]"
            >
              Description
            </label>
            <textarea
              id="modal-task-description"
              rows={3}
              disabled={readOnly}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional task details or acceptance criteria"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-[#1c252e] outline-none transition focus:border-[#00a76f] focus:ring-2 focus:ring-[#00a76f]/15 disabled:bg-slate-50 disabled:text-[#637381]"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="modal-task-status"
                className="block text-sm font-medium text-[#1c252e]"
              >
                Status
              </label>
              <select
                id="modal-task-status"
                disabled={readOnly}
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#1c252e] outline-none transition focus:border-[#00a76f] focus:ring-2 focus:ring-[#00a76f]/15 disabled:bg-slate-50 disabled:text-[#637381]"
              >
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="done">Done</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="modal-task-priority"
                className="block text-sm font-medium text-[#1c252e]"
              >
                Priority
              </label>
              <select
                id="modal-task-priority"
                disabled={readOnly}
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#1c252e] outline-none transition focus:border-[#00a76f] focus:ring-2 focus:ring-[#00a76f]/15 disabled:bg-slate-50 disabled:text-[#637381]"
              >
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="modal-task-assignee"
              className="block text-sm font-medium text-[#1c252e]"
            >
              Assignee (optional)
            </label>
            <select
              id="modal-task-assignee"
              disabled={readOnly}
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#1c252e] outline-none transition focus:border-[#00a76f] focus:ring-2 focus:ring-[#00a76f]/15 disabled:bg-slate-50 disabled:text-[#637381]"
            >
              <option value="">Unassigned</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} · {u.role} ({u.email})
                </option>
              ))}
            </select>
          </div>

          {mode === "create" && canUploadImages ? (
            <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#637381]">
                  Images {pendingFiles.length > 0 ? `(${pendingFiles.length})` : ""}
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  className="hidden"
                  onChange={(e) => handleQueueFiles(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1c252e] transition hover:border-[#00a76f] hover:text-[#007867]"
                >
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add images</span>
                </button>
              </div>
              {fileError ? (
                <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
                  {fileError}
                </p>
              ) : null}
              {pendingFiles.length === 0 ? (
                <p className="text-xs text-[#919eab]">
                  Optional. PNG, JPEG, WebP, or GIF (max 5 MB each, up to 10).
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {pendingFiles.map((file, idx) => (
                    <li
                      key={`${file.name}-${file.size}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#1c252e]"
                    >
                      <span className="truncate">{file.name}</span>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="tabular-nums text-[11px] text-[#919eab]">
                          {(file.size / 1024).toFixed(0)} KB
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingFiles((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          aria-label={`Remove ${file.name}`}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {mode === "edit" && initialTask && token ? (
            <div className="border-t border-slate-100 pt-4">
              <TaskImageGallery
                token={token}
                taskId={initialTask.id}
                canUpload={canUploadImages}
                canDelete={canDeleteImages}
                onCountChange={(count) =>
                  onAttachmentCountChange?.(initialTask.id, count)
                }
              />
            </div>
          ) : null}

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#1c252e] transition hover:bg-slate-50"
            >
              {readOnly ? "Close" : "Cancel"}
            </button>
            {!readOnly ? (
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1c252e] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#2c3844] disabled:opacity-60"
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
                      ? "Create task"
                      : "Save changes"}
                </span>
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  );
}
