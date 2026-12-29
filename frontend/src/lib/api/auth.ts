import { apiRequest } from "@/lib/api/client";
import type {
  DevEmailLogResponse,
  LoginRequest,
  LoginResponse,
  SeedUsersResponse,
  UserSummary,
  Verify2faRequest,
  Verify2faResponse,
} from "@/types/api";

export function seedDemoUsers(): Promise<SeedUsersResponse> {
  return apiRequest<SeedUsersResponse>("/seed/users", {
    method: "POST",
  });
}

export function startLogin(payload: LoginRequest): Promise<LoginResponse> {
  return apiRequest<LoginResponse>("/auth/login", {
    method: "POST",
    body: payload,
  });
}

export function verifyTwoFactor(
  payload: Verify2faRequest
): Promise<Verify2faResponse> {
  return apiRequest<Verify2faResponse>("/auth/verify-2fa", {
    method: "POST",
    body: payload,
  });
}

export function fetchCurrentUser(token: string): Promise<UserSummary> {
  return apiRequest<UserSummary>("/auth/me", {
    method: "GET",
    token,
  });
}

export function fetchLatestDevEmailLog(
  email?: string
): Promise<DevEmailLogResponse> {
  const query = email ? `?email=${encodeURIComponent(email.trim())}` : "";
  return apiRequest<DevEmailLogResponse>(`/dev/email-logs/latest${query}`, {
    method: "GET",
  });
}
