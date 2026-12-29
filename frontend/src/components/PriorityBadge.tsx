import type { TaskPriority } from "@/types/api";

const CONFIG: Record<
  TaskPriority,
  { label: string; className: string; dotClass: string }
> = {
  high: {
    label: "High",
    className: "bg-rose-50 text-rose-700 ring-rose-200/80",
    dotClass: "bg-rose-500",
  },
  medium: {
    label: "Medium",
    className: "bg-amber-50 text-amber-800 ring-amber-200/80",
    dotClass: "bg-amber-500",
  },
  low: {
    label: "Low",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-200/80",
    dotClass: "bg-emerald-500",
  },
};

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const { label, className, dotClass } = CONFIG[priority];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
