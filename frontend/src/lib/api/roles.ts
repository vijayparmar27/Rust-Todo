import { apiRequest } from "@/lib/api/client";
import type {
  CreateRoleRequest,
  ListRolesResponse,
  RoleItem,
  UpdateRoleRequest,
} from "@/types/api";

export function listRoles(token: string): Promise<ListRolesResponse> {
  return apiRequest<ListRolesResponse>("/roles", {
    method: "GET",
    token,
  });
}

export function createRole(
  token: string,
  payload: CreateRoleRequest
): Promise<RoleItem> {
  return apiRequest<RoleItem>("/roles", {
    method: "POST",
    token,
    body: payload,
  });
}

export function updateRole(
  token: string,
  roleId: string,
  payload: UpdateRoleRequest
): Promise<RoleItem> {
  return apiRequest<RoleItem>(`/roles/${encodeURIComponent(roleId)}`, {
    method: "PATCH",
    token,
    body: payload,
  });
}

export function deleteRole(
  token: string,
  roleId: string
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/roles/${encodeURIComponent(roleId)}`,
    {
      method: "DELETE",
      token,
    }
  );
}
