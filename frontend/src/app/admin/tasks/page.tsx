"use client";

import { Suspense } from "react";
import { AuthGuard } from "@/components/AuthGuard";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminTasksListView } from "@/components/admin/AdminTasksListView";

export default function AdminTasksPage() {
  return (
    <AuthGuard requiredModule="tasks" requiredAction="read">
      <AdminShell>
        <Suspense fallback={<LoadingSpinner label="Loading task list..." />}>
          <AdminTasksListView />
        </Suspense>
      </AdminShell>
    </AuthGuard>
  );
}
