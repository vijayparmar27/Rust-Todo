import { apiRequest } from "@/lib/api/client";
import type {
  CreateUserRequest,
  ListUsersResponse,
  TeamMember,
  UpdateUserRequest,
} from "@/types/api";

export function listUsers(token: string): Promise<ListUsersResponse> {
  return apiRequest<ListUsersResponse>("/users", {
    method: "GET",
    token,
  });
}

export function createUser(
  token: string,
  payload: CreateUserRequest
): Promise<TeamMember> {
  return apiRequest<TeamMember>("/users", {
    method: "POST",
    token,
    body: payload,
  });
}

export function updateUser(
  token: string,
  userId: string,
  payload: UpdateUserRequest
): Promise<TeamMember> {
  return apiRequest<TeamMember>(`/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    token,
    body: payload,
  });
}

export function deleteUser(
  token: string,
  userId: string
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/users/${encodeURIComponent(userId)}`,
    {
      method: "DELETE",
      token,
    }
  );
}
