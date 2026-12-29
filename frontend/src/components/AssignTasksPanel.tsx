"use client";

import { CheckSquare, Loader2, UserCheck, X } from "lucide-react";
import type { TeamMember } from "@/types/api";

interface AssignTasksPanelProps {
  users: TeamMember[];
  selectedAssigneeId: string;
  onAssigneeChange: (id: string) => void;
  selectedCount: number;
  onAssign: () => Promise<void>;
  onClearSelection: () => void;
  assigning: boolean;
}

export function AssignTasksPanel({
  users,
  selectedAssigneeId,
  onAssigneeChange,
  selectedCount,
  onAssign,
  onClearSelection,
  assigning,
}: AssignTasksPanelProps) {
  if (selectedCount === 0) return null;

  return (
    <div className="animate-panel-in flex flex-col gap-3 rounded-2xl bg-slate-900 px-4 py-3.5 text-white shadow-lg shadow-slate-900/15 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2.5 text-sm">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/25 text-indigo-300 ring-1 ring-inset ring-indigo-400/30">
          <CheckSquare className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="font-semibold">
          {selectedCount} task{selectedCount === 1 ? "" : "s"} selected
        </span>
        <button
          type="button"
          onClick={onClearSelection}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs text-slate-300 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-3 w-3" aria-hidden="true" />
          Clear
        </button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="assignee-select" className="sr-only">
          Select assignee
        </label>
        <select
          id="assignee-select"
          value={selectedAssigneeId}
          onChange={(e) => onAssigneeChange(e.target.value)}
          className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-sm text-white outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/30"
        >
          {users.length === 0 ? (
            <option value="" className="text-slate-900">
              No members available
            </option>
          ) : (
            users.map((u) => (
              <option key={u.id} value={u.id} className="text-slate-900">
                {u.full_name} ({u.email}) — {u.role}
              </option>
            ))
          )}
        </select>

        <button
          type="button"
          onClick={() => void onAssign()}
          disabled={assigning || !selectedAssigneeId}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-500 px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {assigning ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <UserCheck className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{assigning ? "Assigning..." : "Assign Selected"}</span>
        </button>
      </div>
    </div>
  );
}
