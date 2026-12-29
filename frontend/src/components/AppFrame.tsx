"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { useAuth } from "@/context/AuthContext";
import { hasAnyAdminPermission } from "@/lib/permissions";

export function AppFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, isHydrated } = useAuth();

  const usesAdminShell =
    pathname.startsWith("/admin") ||
    (pathname === "/tasks" && (!isHydrated || hasAnyAdminPermission(user)));

  if (usesAdminShell) {
    return <div className="min-h-screen bg-[#f9fafb]">{children}</div>;
  }

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden">
      <AppHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-3.5 py-5 sm:px-6 sm:py-8 lg:px-8">
        {children}
      </main>
      <footer className="border-t border-slate-200/80 bg-white/70 px-4 py-4 text-center text-xs text-slate-500">
        Rust Axum &bull; PostgreSQL (SQLx) &bull; Redis Cache &bull; Next.js + Tailwind CSS
      </footer>
    </div>
  );
}
