import { Database, Zap } from "lucide-react";

interface CacheStatusPillProps {
  hit: boolean;
}

export function CacheStatusPill({ hit }: CacheStatusPillProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${
        hit
          ? "bg-emerald-50 text-emerald-800 ring-emerald-200/90 shadow-xs"
          : "bg-amber-50 text-amber-800 ring-amber-200/90 shadow-xs"
      }`}
    >
      {hit ? (
        <>
          <Zap className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          <span className="font-mono text-[11px]">cache.hit = true</span>
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800">
            Redis HIT
          </span>
        </>
      ) : (
        <>
          <Database className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
          <span className="font-mono text-[11px]">cache.hit = false</span>
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800">
            DB MISS
          </span>
        </>
      )}
    </span>
  );
}
