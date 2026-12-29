"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { hasAnyAdminPermission } from "@/lib/permissions";

export default function HomePage() {
  const { user, token, isHydrated } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isHydrated) return;
    if (!token || !user) {
      router.replace("/login");
    } else if (hasAnyAdminPermission(user)) {
      router.replace("/admin");
    } else {
      router.replace("/tasks");
    }
  }, [isHydrated, token, user, router]);

  return <LoadingSpinner label="Loading workspace..." />;
}
