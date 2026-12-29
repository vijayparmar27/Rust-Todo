"use client";

import { useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { fetchLatestDevEmailLog } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import type { DevEmailLogResponse } from "@/types/api";

interface DevEmailCodeHelperProps {
  email: string;
  onCodeFetched: (code: string) => void;
}

export function DevEmailCodeHelper({
  email,
  onCodeFetched,
}: DevEmailCodeHelperProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entry, setEntry] = useState<DevEmailLogResponse | null>(null);

  const handleFetch = async () => {
    setLoading(true);
    setError(null);
    try {
      const log = await fetchLatestDevEmailLog(email);
      setEntry(log);
      onCodeFetched(log.verification_code);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load dev email verification log."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-lg border border-dashed border-indigo-200 bg-indigo-50/60 p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-medium text-indigo-900">
          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Dev Email Log Helper</span>
        </div>
        <button
          type="button"
          onClick={handleFetch}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 font-medium text-indigo-700 ring-1 ring-indigo-200 transition hover:bg-indigo-100 disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
          Fetch latest code
        </button>
      </div>
      <p className="mt-1.5 text-[11px] text-indigo-800/75">
        Reads <code className="font-mono">GET /dev/email-logs/latest</code> (uses{" "}
        <code className="font-mono">DEV_STATIC_2FA_CODE</code> from{" "}
        <code className="font-mono">backend/.env</code> when set in dev).
      </p>
      {entry ? (
        <div className="mt-2.5 rounded border border-indigo-100 bg-white px-3 py-2 text-slate-700">
          <p>
            Recipient: <span className="font-medium">{entry.recipient_email}</span>
          </p>
          <p className="mt-1">
            Verification code:{" "}
            <span className="font-mono text-sm font-bold tracking-widest text-indigo-700">
              {entry.verification_code}
            </span>
          </p>
        </div>
      ) : null}
      {error ? <p className="mt-2 text-rose-700">{error}</p> : null}
    </div>
  );
}
