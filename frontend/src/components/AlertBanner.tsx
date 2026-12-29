import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

type AlertVariant = "success" | "error" | "info" | "warning";

const STYLES: Record<AlertVariant, { box: string; icon: string }> = {
  success: {
    box: "border-emerald-200/90 bg-emerald-50/90 text-emerald-950",
    icon: "text-emerald-600",
  },
  error: {
    box: "border-rose-200/90 bg-rose-50/90 text-rose-950",
    icon: "text-rose-600",
  },
  info: {
    box: "border-indigo-200/90 bg-indigo-50/90 text-indigo-950",
    icon: "text-indigo-600",
  },
  warning: {
    box: "border-amber-200/90 bg-amber-50/90 text-amber-950",
    icon: "text-amber-600",
  },
};

interface AlertBannerProps {
  variant: AlertVariant;
  title?: string;
  message: string;
  onDismiss?: () => void;
}

export function AlertBanner({
  variant,
  title,
  message,
  onDismiss,
}: AlertBannerProps) {
  const Icon =
    variant === "success"
      ? CheckCircle2
      : variant === "info"
        ? Info
        : AlertCircle;

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={`animate-panel-in flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xs ${STYLES[variant].box}`}
    >
      <Icon
        className={`mt-0.5 h-4 w-4 shrink-0 ${STYLES[variant].icon}`}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        <p className={title ? "mt-0.5 opacity-90" : ""}>{message}</p>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-md p-0.5 opacity-60 transition hover:bg-black/5 hover:opacity-100"
          aria-label="Dismiss notification"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
