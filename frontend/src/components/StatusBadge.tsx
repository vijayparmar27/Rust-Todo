import type { TaskStatus } from "@/types/api";

const CONFIG: Record<
  TaskStatus,
  { label: string; className: string; dotClass: string }
> = {
  todo: {
    label: "To Do",
    className: "bg-slate-100 text-slate-700 ring-slate-200/90",
    dotClass: "bg-slate-400",
  },
  in_progress: {
    label: "In Progress",
    className: "bg-sky-50 text-sky-700 ring-sky-200/80",
    dotClass: "bg-sky-500",
  },
  done: {
    label: "Done",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-200/80",
    dotClass: "bg-emerald-500",
  },
};

export function StatusBadge({ status }: { status: TaskStatus }) {
  const { label, className, dotClass } = CONFIG[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
