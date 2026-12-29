"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { fetchCurrentUser } from "@/lib/api/auth";
import type { UserSummary } from "@/types/api";

const TOKEN_STORAGE_KEY = "task_manager_jwt";
const USER_STORAGE_KEY = "task_manager_user";

interface AuthContextValue {
  token: string | null;
  user: UserSummary | null;
  isHydrated: boolean;
  setSession: (token: string, user: UserSummary) => void;
  refreshSession: () => Promise<void>;
  clearSession: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserSummary | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  const clearSession = useCallback(() => {
    setToken(null);
    setUser(null);
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      window.sessionStorage.removeItem(USER_STORAGE_KEY);
    }
  }, []);

  const setSession = useCallback((nextToken: string, nextUser: UserSummary) => {
    setToken(nextToken);
    setUser(nextUser);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
      window.sessionStorage.setItem(USER_STORAGE_KEY, JSON.stringify(nextUser));
    }
  }, []);

  const refreshSession = useCallback(async () => {
    const activeToken =
      token ??
      (typeof window !== "undefined"
        ? window.sessionStorage.getItem(TOKEN_STORAGE_KEY)
        : null);
    if (!activeToken) return;
    try {
      const verifiedUser = await fetchCurrentUser(activeToken);
      setToken(activeToken);
      setUser(verifiedUser);
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(
          USER_STORAGE_KEY,
          JSON.stringify(verifiedUser)
        );
      }
    } catch {
      clearSession();
    }
  }, [token, clearSession]);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      const storedToken = window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
      const storedUserRaw = window.sessionStorage.getItem(USER_STORAGE_KEY);

      if (!storedToken) {
        if (active) setIsHydrated(true);
        return;
      }

      if (storedUserRaw) {
        try {
          const parsed = JSON.parse(storedUserRaw) as UserSummary;
          if (active) {
            setToken(storedToken);
            setUser(parsed);
          }
        } catch {
          // Ignore malformed cached user JSON; /auth/me below will validate or clear.
        }
      }

      try {
        const verifiedUser = await fetchCurrentUser(storedToken);
        if (active) {
          setToken(storedToken);
          setUser(verifiedUser);
          window.sessionStorage.setItem(
            USER_STORAGE_KEY,
            JSON.stringify(verifiedUser)
          );
        }
      } catch {
        if (active) clearSession();
      } finally {
        if (active) setIsHydrated(true);
      }
    }

    void hydrate();

    return () => {
      active = false;
    };
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      token,
      user,
      isHydrated,
      setSession,
      refreshSession,
      clearSession,
    }),
    [token, user, isHydrated, setSession, refreshSession, clearSession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
