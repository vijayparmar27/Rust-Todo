import { API_BASE_URL } from "@/lib/config";
import { ApiError, apiRequest } from "@/lib/api/client";
import type {
  ApiErrorPayload,
  ListAttachmentsResponse,
  TaskAttachment,
} from "@/types/api";

export function listTaskAttachments(
  token: string,
  taskId: string
): Promise<ListAttachmentsResponse> {
  return apiRequest<ListAttachmentsResponse>(
    `/tasks/${encodeURIComponent(taskId)}/attachments`,
    {
      method: "GET",
      token,
    }
  );
}

export async function uploadTaskImage(
  token: string,
  taskId: string,
  file: File
): Promise<TaskAttachment> {
  const formData = new FormData();
  formData.append("file", file);

  let response: Response;
  try {
    response = await fetch(
      `${API_BASE_URL}/tasks/${encodeURIComponent(taskId)}/attachments`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        body: formData,
        cache: "no-store",
      }
    );
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      `Unable to reach API at ${API_BASE_URL}. Confirm the Rust backend is running.`
    );
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const errPayload = data as ApiErrorPayload | null;
    throw new ApiError(
      response.status,
      errPayload?.error?.code ?? `HTTP_${response.status}`,
      errPayload?.error?.message ??
        (response.statusText || `Upload failed with status ${response.status}`)
    );
  }
  return data as TaskAttachment;
}

export async function fetchAttachmentBlobUrl(
  token: string,
  attachmentUrl: string
): Promise<string> {
  const response = await fetch(`${API_BASE_URL}${attachmentUrl}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new ApiError(response.status, "IMAGE_FETCH_FAILED", "Failed to load image.");
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export function deleteTaskAttachment(
  token: string,
  taskId: string,
  attachmentId: string
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachmentId)}`,
    {
      method: "DELETE",
      token,
    }
  );
}
