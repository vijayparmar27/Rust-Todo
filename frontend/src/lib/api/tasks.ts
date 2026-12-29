import { apiRequest } from "@/lib/api/client";
import type {
  AssignTasksRequest,
  AssignTasksResponse,
  CreateTaskRequest,
  ListTasksResponse,
  TaskDetail,
  UpdateTaskRequest,
  ViewMyTasksResponse,
} from "@/types/api";

export function createTask(
  token: string,
  payload: CreateTaskRequest
): Promise<TaskDetail> {
  return apiRequest<TaskDetail>("/tasks", {
    method: "POST",
    token,
    body: payload,
  });
}

export function listAllTasks(token: string): Promise<ListTasksResponse> {
  return apiRequest<ListTasksResponse>("/tasks", {
    method: "GET",
    token,
  });
}

export function assignTasks(
  token: string,
  payload: AssignTasksRequest
): Promise<AssignTasksResponse> {
  return apiRequest<AssignTasksResponse>("/tasks/assign", {
    method: "POST",
    token,
    body: payload,
  });
}

export function updateTask(
  token: string,
  taskId: string,
  payload: UpdateTaskRequest
): Promise<TaskDetail> {
  return apiRequest<TaskDetail>(`/tasks/${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    token,
    body: payload,
  });
}

export function viewMyTasks(token: string): Promise<ViewMyTasksResponse> {
  return apiRequest<ViewMyTasksResponse>("/tasks/view-my-tasks", {
    method: "GET",
    token,
  });
}

export function deleteTask(
  token: string,
  taskId: string
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/tasks/${encodeURIComponent(taskId)}`,
    {
      method: "DELETE",
      token,
    }
  );
}
