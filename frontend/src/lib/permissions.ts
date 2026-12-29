import type {
  ModuleName,
  ModulePermission,
  PermissionAction,
  RoleItem,
  UserSummary,
} from "@/types/api";

export const PERMISSION_MODULES: {
  key: ModuleName;
  label: string;
  description: string;
}[] = [
  {
    key: "tasks",
    label: "Tasks",
    description: "All-tasks list, create/assign/edit, and delete",
  },
  {
    key: "users",
    label: "Users",
    description: "Team directory, onboard/edit roles, and remove members",
  },
  {
    key: "roles",
    label: "Roles",
    description: "Dynamic roles list, permission matrix, and delete",
  },
];

export function emptyPermissionMatrix(enabled = false): ModulePermission[] {
  return PERMISSION_MODULES.map((m) => ({
    module: m.key,
    can_read: enabled,
    can_write: enabled,
    can_delete: enabled,
  }));
}

export function hasPermission(
  user: UserSummary | null | undefined,
  module: ModuleName,
  action: PermissionAction
): boolean {
  if (!user) return false;
  if (user.permissions && user.permissions.length > 0) {
    const entry = user.permissions.find((p) => p.module === module);
    if (!entry) return false;
    if (action === "read") return entry.can_read;
    if (action === "write") return entry.can_write;
    return entry.can_delete;
  }
  return user.role === "admin";
}

export function isWorkspaceAdminRole(role: RoleItem): boolean {
  if (role.slug === "admin") return true;
  const usersWrite = role.permissions?.some(
    (p) => p.module === "users" && p.can_write
  );
  const rolesWrite = role.permissions?.some(
    (p) => p.module === "roles" && p.can_write
  );
  return Boolean(usersWrite && rolesWrite);
}

export function hasAnyAdminPermission(
  user: UserSummary | null | undefined
): boolean {
  if (!user) return false;
  return (
    hasPermission(user, "tasks", "read") ||
    hasPermission(user, "users", "read") ||
    hasPermission(user, "roles", "read") ||
    user.role === "admin" ||
    Boolean(user.can_manage_workspace)
  );
}

export function formatRoleLabel(role: string): string {
  if (role === "admin") return "Admin";
  if (role === "staff") return "Staff";
  return role
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatPermissionSummary(perm: ModulePermission): string {
  const letters: string[] = [];
  if (perm.can_read) letters.push("R");
  if (perm.can_write) letters.push("W");
  if (perm.can_delete) letters.push("D");
  return letters.length > 0 ? letters.join("/") : "—";
}
