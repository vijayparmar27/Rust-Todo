import { ShieldCheck, UserRound } from "lucide-react";
import { formatRoleLabel } from "@/lib/permissions";
import type { UserRole } from "@/types/api";

export function RoleBadge({ role }: { role: UserRole }) {
  const isAdmin = role === "admin";
  const isStaff = role === "staff";
  return (
    <span
      title={role}
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
        isAdmin
          ? "bg-indigo-50 text-indigo-700 ring-indigo-200/80"
          : isStaff
            ? "bg-slate-100 text-slate-700 ring-slate-200/90"
            : "bg-emerald-50 text-[#007867] ring-emerald-200/80"
      }`}
    >
      {isAdmin ? (
        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
      ) : (
        <UserRound className="h-3 w-3" aria-hidden="true" />
      )}
      <span>{formatRoleLabel(role)}</span>
    </span>
  );
}
