"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2, X, ZoomIn } from "lucide-react";
import {
  deleteTaskAttachment,
  fetchAttachmentBlobUrl,
  listTaskAttachments,
  uploadTaskImage,
} from "@/lib/api/attachments";
import { ApiError } from "@/lib/api/client";
import type { TaskAttachment } from "@/types/api";

const ALLOWED_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_BYTES = 5 * 1024 * 1024;

interface AuthImageProps {
  token: string;
  attachment: TaskAttachment;
  onPreview: (url: string, name: string) => void;
  canDelete?: boolean;
  deleting?: boolean;
  onDelete?: () => void;
  compact?: boolean;
}

function AuthImageThumbnail({
  token,
  attachment,
  onPreview,
  canDelete,
  deleting,
  onDelete,
  compact,
}: AuthImageProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    fetchAttachmentBlobUrl(token, attachment.url)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [token, attachment.url]);

  return (
    <div
      className={`group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 ${
        compact ? "h-16 w-16" : "aspect-square w-full"
      }`}
    >
      {blobUrl ? (
        <button
          type="button"
          onClick={() => onPreview(blobUrl, attachment.original_filename)}
          className="block h-full w-full cursor-zoom-in"
          title={`Preview ${attachment.original_filename}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={blobUrl}
            alt={attachment.original_filename}
            className="h-full w-full object-cover transition group-hover:scale-105"
          />
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#1c252e]/0 text-white opacity-0 transition group-hover:bg-[#1c252e]/30 group-hover:opacity-100">
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>
      ) : failed ? (
        <div className="flex h-full w-full items-center justify-center text-[10px] text-rose-500">
          Error
        </div>
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <Loader2
            className="h-4 w-4 animate-spin text-slate-400"
            aria-hidden="true"
          />
        </div>
      )}

      {canDelete && onDelete ? (
        <button
          type="button"
          disabled={deleting}
          onClick={onDelete}
          aria-label={`Delete ${attachment.original_filename}`}
          className="absolute right-1 top-1 inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-slate-600 shadow-xs transition hover:bg-rose-600 hover:text-white disabled:opacity-50"
        >
          {deleting ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          )}
        </button>
      ) : null}
    </div>
  );
}

interface TaskImageGalleryProps {
  token: string;
  taskId: string;
  canUpload?: boolean;
  canDelete?: boolean;
  compact?: boolean;
  hideWhenEmpty?: boolean;
  onCountChange?: (count: number) => void;
}

export function TaskImageGallery({
  token,
  taskId,
  canUpload = false,
  canDelete = false,
  compact = false,
  hideWhenEmpty = false,
  onCountChange,
}: TaskImageGalleryProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<TaskAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(
    null
  );

  useEffect(() => {
    let active = true;
    listTaskAttachments(token, taskId)
      .then((res) => {
        if (!active) return;
        setItems(res.attachments);
        onCountChange?.(res.attachments.length);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status !== 403) {
          if (err.status === 404 && err.code === "HTTP_404") {
            setError(
              "Image attachments endpoint not found. Please restart the backend server to load migration 0006 and the new routes."
            );
          } else {
            setError(err.message);
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, taskId]);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setUploading(true);
    try {
      const nextItems = [...items];
      for (const file of Array.from(files)) {
        if (!ALLOWED_TYPES.includes(file.type)) {
          throw new Error(
            `"${file.name}" is unsupported. Upload PNG, JPEG, WebP, or GIF.`
          );
        }
        if (file.size > MAX_BYTES) {
          throw new Error(`"${file.name}" exceeds the 5 MB limit.`);
        }
        const created = await uploadTaskImage(token, taskId, file);
        nextItems.push(created);
      }
      setItems(nextItems);
      onCountChange?.(nextItems.length);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to upload image."
      );
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleDelete = async (attachment: TaskAttachment) => {
    setDeletingId(attachment.id);
    setError(null);
    try {
      await deleteTaskAttachment(token, taskId, attachment.id);
      const nextItems = items.filter((i) => i.id !== attachment.id);
      setItems(nextItems);
      onCountChange?.(nextItems.length);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete image."
      );
    } finally {
      setDeletingId(null);
    }
  };

  if (hideWhenEmpty && !loading && items.length === 0 && !canUpload) {
    return null;
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-[#637381]">
          Images {items.length > 0 ? `(${items.length})` : ""}
        </span>

        {canUpload ? (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              className="hidden"
              onChange={(e) => void handleFilesSelected(e.target.files)}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1c252e] transition hover:border-[#00a76f] hover:text-[#007867] disabled:opacity-60"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{uploading ? "Uploading..." : "Upload image"}</span>
            </button>
          </>
        ) : null}
      </div>

      {error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-[#919eab]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Loading images...</span>
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-3 text-center text-xs text-[#919eab]">
          {canUpload
            ? "No images attached yet. PNG, JPEG, WebP, or GIF (max 5 MB each)."
            : "No images attached."}
        </p>
      ) : (
        <div
          className={
            compact
              ? "flex flex-wrap gap-2"
              : "grid grid-cols-3 gap-2.5 sm:grid-cols-4"
          }
        >
          {items.map((att) => (
            <AuthImageThumbnail
              key={att.id}
              token={token}
              attachment={att}
              compact={compact}
              canDelete={canDelete}
              deleting={deletingId === att.id}
              onDelete={() => void handleDelete(att)}
              onPreview={(url, name) => setPreview({ url, name })}
            />
          ))}
        </div>
      )}

      {preview ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          onClick={() => setPreview(null)}
          role="dialog"
          aria-modal="true"
          aria-label={preview.name}
        >
          <button
            type="button"
            onClick={() => setPreview(null)}
            aria-label="Close image preview"
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white transition hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          <div
            className="max-h-[90vh] max-w-[92vw] overflow-hidden rounded-2xl bg-black/40 p-2"
            onClick={(e) => e.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={preview.url}
              alt={preview.name}
              className="max-h-[82vh] max-w-full rounded-xl object-contain"
            />
            <p className="mt-2 truncate text-center text-xs text-white/80">
              {preview.name}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
