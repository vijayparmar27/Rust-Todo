"use client";

import { useState } from "react";
import {
  Calendar,
  Check,
  Clock,
  Copy,
  Paperclip,
  Pencil,
  X,
} from "lucide-react";
import { PriorityBadge } from "@/components/PriorityBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { TaskImageGallery } from "@/components/TaskImageGallery";
import { AvatarCircle } from "@/components/admin/AvatarCircle";
import type { TaskPriority, TaskStatus } from "@/types/api";

export interface TaskViewData {
  id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeName?: string | null;
  assigneeEmail?: string | null;
  createdAt?: string;
  updatedAt?: string;
  attachmentCount?: number;
}

interface TaskViewModalProps {
  task: TaskViewData;
  token: string;
  canEdit?: boolean;
  canUploadImages?: boolean;
  canDeleteImages?: boolean;
  onClose: () => void;
  onEdit?: () => void;
  onAttachmentCountChange?: (taskId: string, count: number) => void;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function TaskViewModal({
  task,
  token,
  canEdit = false,
  canUploadImages = false,
  canDeleteImages = false,
  onClose,
  onEdit,
  onAttachmentCountChange,
}: TaskViewModalProps) {
  const [copiedId, setCopiedId] = useState(false);
  const [liveCount, setLiveCount] = useState<number | undefined>(
    task.attachmentCount
  );

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(task.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard may be unavailable outside HTTPS / user gesture
    }
  };

  const handleCountChange = (count: number) => {
    setLiveCount(count);
    onAttachmentCountChange?.(task.id, count);
  };

  const assigneeLabel = task.assigneeName || task.assigneeEmail || null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1c252e]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-view-modal-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={task.status} />
            <PriorityBadge priority={task.priority} />
            <button
              type="button"
              onClick={() => void handleCopyId()}
              title={`Copy full ID: ${task.id}`}
              aria-label={`Copy task ID ${task.id}`}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-[#637381] transition hover:bg-slate-100 hover:text-[#1c252e]"
            >
              {copiedId ? (
                <>
                  <Check className="h-3 w-3 text-[#00a76f]" aria-hidden="true" />
                  <span className="text-[#007867]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>{task.id.slice(0, 8)}</span>
                </>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close task details"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-6 px-5 py-5 sm:px-6">
          <div>
            <h2
              id="task-view-modal-title"
              className="text-xl font-bold leading-snug tracking-tight text-[#1c252e] sm:text-2xl"
            >
              {task.title}
            </h2>

            {task.description !== undefined ? (
              <div className="mt-3 rounded-xl border border-slate-100 bg-[#f9fafb] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#919eab]">
                  Description
                </p>
                {task.description.trim() ? (
                  <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#454f5b]">
                    {task.description}
                  </p>
                ) : (
                  <p className="mt-1.5 text-sm italic text-[#919eab]">
                    No description provided.
                  </p>
                )}
              </div>
            ) : null}
          </div>

          {/* Metadata grid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-100 bg-white p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#919eab]">
                Assignee
              </p>
              <div className="mt-2 flex items-center gap-2.5">
                {assigneeLabel ? (
                  <>
                    <AvatarCircle label={assigneeLabel} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#1c252e]">
                        {task.assigneeName || task.assigneeEmail}
                      </p>
                      {task.assigneeName && task.assigneeEmail ? (
                        <p className="truncate text-xs text-[#637381]">
                          {task.assigneeEmail}
                        </p>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <span className="text-sm italic text-[#919eab]">
                    Unassigned
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 bg-white p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#919eab]">
                Attachments
              </p>
              <div className="mt-2 flex items-center gap-2 text-sm font-semibold text-[#1c252e]">
                <Paperclip
                  className="h-4 w-4 text-[#637381]"
                  aria-hidden="true"
                />
                <span>
                  {liveCount !== undefined
                    ? `${liveCount} image${liveCount === 1 ? "" : "s"}`
                    : "See gallery below"}
                </span>
              </div>
            </div>

            {task.createdAt ? (
              <div className="rounded-xl border border-slate-100 bg-white p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#919eab]">
                  Created
                </p>
                <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-[#454f5b]">
                  <Calendar
                    className="h-4 w-4 text-[#919eab]"
                    aria-hidden="true"
                  />
                  <span>{formatDateTime(task.createdAt)}</span>
                </p>
              </div>
            ) : null}

            {task.updatedAt ? (
              <div className="rounded-xl border border-slate-100 bg-white p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#919eab]">
                  Last updated
                </p>
                <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-[#454f5b]">
                  <Clock
                    className="h-4 w-4 text-[#919eab]"
                    aria-hidden="true"
                  />
                  <span>{formatDateTime(task.updatedAt)}</span>
                </p>
              </div>
            ) : null}
          </div>

          {/* Image gallery */}
          <div className="border-t border-slate-100 pt-5">
            <TaskImageGallery
              token={token}
              taskId={task.id}
              canUpload={canUploadImages}
              canDelete={canDeleteImages}
              onCountChange={handleCountChange}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#f9fafb] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-[#1c252e] transition hover:bg-slate-50"
          >
            Close
          </button>
          {canEdit && onEdit ? (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1c252e] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#00a76f]"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              <span>Edit task</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
