const PALETTES = [
  "bg-indigo-100 text-indigo-700 ring-indigo-200/80",
  "bg-sky-100 text-sky-700 ring-sky-200/80",
  "bg-emerald-100 text-emerald-700 ring-emerald-200/80",
  "bg-violet-100 text-violet-700 ring-violet-200/80",
  "bg-amber-100 text-amber-700 ring-amber-200/80",
  "bg-rose-100 text-rose-700 ring-rose-200/80",
  "bg-teal-100 text-teal-700 ring-teal-200/80",
];

function getInitials(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return "?";
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  const emailName = cleaned.split("@")[0];
  const segments = emailName.split(/[._-]/).filter(Boolean);
  if (segments.length >= 2) {
    return `${segments[0][0]}${segments[1][0]}`.toUpperCase();
  }
  return emailName.slice(0, 2).toUpperCase();
}

function pickPalette(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PALETTES[hash % PALETTES.length];
}

interface UserAvatarProps {
  name: string;
  seed?: string;
  size?: "sm" | "md" | "lg";
}

export function UserAvatar({ name, seed, size = "md" }: UserAvatarProps) {
  const sizeClass =
    size === "sm"
      ? "h-6 w-6 text-[10px]"
      : size === "lg"
        ? "h-10 w-10 text-sm"
        : "h-8 w-8 text-xs";

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ring-1 ring-inset ${sizeClass} ${pickPalette(
        seed ?? name
      )}`}
    >
      {getInitials(name)}
    </span>
  );
}
