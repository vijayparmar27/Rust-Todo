"use client";

import { useState, type FormEvent } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  UserRound,
} from "lucide-react";
import { AlertBanner } from "@/components/AlertBanner";
import { Modal } from "@/components/Modal";
import { ApiError } from "@/lib/api/client";
import { isWorkspaceAdminRole } from "@/lib/permissions";
import type { CreateUserRequest, RoleItem, UserRole } from "@/types/api";

interface AddMemberModalProps {
  open: boolean;
  roles: RoleItem[];
  onClose: () => void;
  onSubmit: (payload: CreateUserRequest) => Promise<void>;
}

function generateStrongPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%*?";
  const all = upper + lower + digits + symbols;

  const bytes = new Uint32Array(14);
  crypto.getRandomValues(bytes);

  const chars = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];
  for (let i = 4; i < 14; i += 1) {
    chars.push(all[bytes[i] % all.length]);
  }
  return chars.join("");
}

export function AddMemberModal({
  open,
  roles,
  onClose,
  onSubmit,
}: AddMemberModalProps) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("staff");
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setFullName("");
    setEmail("");
    setPassword("");
    setRole("staff");
    setShowPassword(false);
    setCopied(false);
    setError(null);
  };

  const handleClose = () => {
    if (submitting) return;
    resetForm();
    onClose();
  };

  const handleGeneratePassword = () => {
    setPassword(generateStrongPassword());
    setShowPassword(true);
    setCopied(false);
  };

  const handleCopyPassword = async () => {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts.
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      setError("Full name must be at least 2 characters.");
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Temporary password must be at least 8 characters.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        full_name: trimmedName,
        email: trimmedEmail,
        password,
        role,
      });
      resetForm();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to create team member."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Add Team Member"
      description="Create a new account with an initial RBAC role. Password is stored as an Argon2id hash."
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <AlertBanner
            variant="error"
            message={error}
            onDismiss={() => setError(null)}
          />
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="member-full-name"
              className="block text-sm font-medium text-slate-700"
            >
              Full name
            </label>
            <input
              id="member-full-name"
              type="text"
              required
              autoFocus
              maxLength={120}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Eve Moneypenny"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            />
          </div>

          <div>
            <label
              htmlFor="member-email"
              className="block text-sm font-medium text-slate-700"
            >
              Work email
            </label>
            <input
              id="member-email"
              type="email"
              required
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="eve@example.com"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="member-password"
              className="block text-sm font-medium text-slate-700"
            >
              Temporary password
            </label>
            <button
              type="button"
              onClick={handleGeneratePassword}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#00a76f] transition hover:text-[#007867]"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Generate strong password</span>
            </button>
          </div>
          <div className="relative mt-1.5 flex items-center gap-1.5">
            <div className="relative flex-1">
              <input
                id="member-password"
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-lg border border-slate-300 py-2 pl-3 pr-10 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-2.5 text-slate-400 transition hover:text-slate-700"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {password ? (
              <button
                type="button"
                onClick={() => void handleCopyPassword()}
                title="Copy password"
                aria-label="Copy password"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            New members sign in with this password plus a 6-digit email 2FA code.
          </p>
        </div>

        <div>
          <span className="block text-sm font-medium text-slate-700">
            Assign role
          </span>
          <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {(roles.length > 0
              ? roles
              : [
                  {
                    id: "default-staff",
                    slug: "staff",
                    name: "Staff",
                    description: "Can view their own assigned tasks.",
                    is_system: true,
                    can_manage_workspace: false,
                    permissions: [],
                    user_count: 0,
                    created_at: "",
                    updated_at: "",
                  },
                  {
                    id: "default-admin",
                    slug: "admin",
                    name: "Admin",
                    description: "Full access to tasks, members, and roles.",
                    is_system: true,
                    can_manage_workspace: true,
                    permissions: [],
                    user_count: 0,
                    created_at: "",
                    updated_at: "",
                  },
                ]
            ).map((r) => {
              const selected = role === r.slug;
              return (
                <button
                  key={r.slug}
                  type="button"
                  onClick={() => setRole(r.slug)}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    selected
                      ? "border-[#00a76f] bg-[#00a76f]/8 ring-2 ring-[#00a76f]/20"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-sm font-semibold text-[#1c252e]">
                    <span className="inline-flex items-center gap-2">
                      {isWorkspaceAdminRole(r) ? (
                        <ShieldCheck
                          className={`h-4 w-4 ${
                            selected ? "text-[#00a76f]" : "text-slate-500"
                          }`}
                        />
                      ) : (
                        <UserRound
                          className={`h-4 w-4 ${
                            selected ? "text-[#00a76f]" : "text-slate-500"
                          }`}
                        />
                      )}
                      <span>{r.name}</span>
                    </span>
                    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] font-medium text-slate-500">
                      {r.slug}
                    </code>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#637381]">
                    {r.description ||
                      (r.can_manage_workspace
                        ? "Full workspace admin access."
                        : "Can view assigned tasks only.")}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={handleClose}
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
              <UserPlus className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{submitting ? "Adding member..." : "Add Member"}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
