"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Save } from "lucide-react";
import { AlertBanner } from "@/components/AlertBanner";
import { Modal } from "@/components/Modal";
import { ApiError } from "@/lib/api/client";
import { formatRoleLabel, isWorkspaceAdminRole } from "@/lib/permissions";
import type {
  RoleItem,
  TeamMember,
  UpdateUserRequest,
  UserRole,
} from "@/types/api";

interface EditMemberModalProps {
  member: TeamMember | null;
  roles: RoleItem[];
  currentUserId: string;
  adminCount: number;
  onClose: () => void;
  onSubmit: (userId: string, payload: UpdateUserRequest) => Promise<void>;
}

interface EditMemberFormProps {
  member: TeamMember;
  roles: RoleItem[];
  currentUserId: string;
  adminCount: number;
  onClose: () => void;
  onSubmit: (userId: string, payload: UpdateUserRequest) => Promise<void>;
}

function EditMemberForm({
  member,
  roles,
  currentUserId,
  adminCount,
  onClose,
  onSubmit,
}: EditMemberFormProps) {
  const [fullName, setFullName] = useState(member.full_name);
  const [role, setRole] = useState<UserRole>(member.role);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSelf = member.id === currentUserId;
  const memberRoleObj = roles.find((r) => r.slug === member.role);
  const memberIsAdmin = memberRoleObj
    ? isWorkspaceAdminRole(memberRoleObj)
    : member.role === "admin";
  const isLastAdmin = memberIsAdmin && adminCount <= 1;
  const demotionLocked = isSelf || isLastAdmin;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = fullName.trim();
    if (trimmed.length < 2) {
      setError("Full name must be at least 2 characters.");
      return;
    }

    const payload: UpdateUserRequest = {};
    if (trimmed !== member.full_name) payload.full_name = trimmed;
    if (role !== member.role) payload.role = role;

    if (!payload.full_name && !payload.role) {
      onClose();
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(member.id, payload);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to update team member."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? (
        <AlertBanner
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      <div>
        <label
          htmlFor="edit-member-name"
          className="block text-sm font-medium text-slate-700"
        >
          Full name
        </label>
        <input
          id="edit-member-name"
          type="text"
          required
          maxLength={120}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
        />
      </div>

      <div>
        <label
          htmlFor="edit-member-role"
          className="block text-sm font-medium text-slate-700"
        >
          Role
        </label>
        <select
          id="edit-member-role"
          value={role}
          disabled={demotionLocked}
          onChange={(e) => setRole(e.target.value as UserRole)}
          className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
        >
          {roles.length > 0 ? (
            roles.map((r) => (
              <option key={r.slug} value={r.slug}>
                {r.name} ({r.slug})
                {isWorkspaceAdminRole(r) ? " — Admin access" : ""}
              </option>
            ))
          ) : (
            <>
              <option value="staff">Staff — View assigned tasks</option>
              <option value="admin">Admin — Full workspace access</option>
              {member.role !== "admin" && member.role !== "staff" ? (
                <option value={member.role}>
                  {formatRoleLabel(member.role)} ({member.role})
                </option>
              ) : null}
            </>
          )}
        </select>
        {isSelf ? (
          <p className="mt-1 text-xs text-slate-500">
            You cannot demote your own administrator account.
          </p>
        ) : isLastAdmin ? (
          <p className="mt-1 text-xs text-slate-500">
            At least one administrator account must remain active.
          </p>
        ) : (
          <p className="mt-1 text-xs text-slate-500">
            Role changes apply immediately to active sessions and evict this
            user&apos;s Redis task cache.
          </p>
        )}
      </div>

      <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1c252e] px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-[#00a76f] disabled:opacity-60"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{submitting ? "Saving..." : "Save Changes"}</span>
        </button>
      </div>
    </form>
  );
}

export function EditMemberModal({
  member,
  roles,
  currentUserId,
  adminCount,
  onClose,
  onSubmit,
}: EditMemberModalProps) {
  return (
    <Modal
      open={Boolean(member)}
      onClose={onClose}
      title="Edit Team Member"
      description={member?.email}
      maxWidthClass="max-w-md"
    >
      {member ? (
        <EditMemberForm
          key={`${member.id}:${member.updated_at}`}
          member={member}
          roles={roles}
          currentUserId={currentUserId}
          adminCount={adminCount}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </Modal>
  );
}
