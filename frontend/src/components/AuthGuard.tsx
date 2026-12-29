"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertBanner } from "@/components/AlertBanner";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useAuth } from "@/context/AuthContext";
import { hasAnyAdminPermission, hasPermission } from "@/lib/permissions";
import type { ModuleName, PermissionAction, UserRole } from "@/types/api";

interface AuthGuardProps {
  children: ReactNode;
  requiredRole?: UserRole;
  requiredModule?: ModuleName;
  requiredAction?: PermissionAction;
}

export function AuthGuard({
  children,
  requiredRole,
  requiredModule,
  requiredAction = "read",
}: AuthGuardProps) {
  const { user, token, isHydrated } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isHydrated && (!token || !user)) {
      router.replace("/login");
    }
  }, [isHydrated, token, user, router]);

  if (!isHydrated) {
    return <LoadingSpinner label="Verifying session..." />;
  }

  if (!token || !user) {
    return <LoadingSpinner label="Redirecting to login..." />;
  }

  const authorized = requiredModule
    ? hasPermission(user, requiredModule, requiredAction)
    : !requiredRole ||
      (requiredRole === "admin"
        ? hasAnyAdminPermission(user)
        : user.role === requiredRole);

  if (!authorized) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <AlertBanner
          variant="error"
          title="403 Forbidden — Access Restricted"
          message={
            requiredModule
              ? `Your role "${user.role}" is missing the '${requiredModule}:${requiredAction}' permission.`
              : `Your account (${user.email}) has role "${user.role}". Workspace administrator access is required for this page.`
          }
        />
      </div>
    );
  }

  return <>{children}</>;
}
