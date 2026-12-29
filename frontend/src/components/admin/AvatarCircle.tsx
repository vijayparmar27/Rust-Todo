const PALETTE = [
  "bg-emerald-100 text-emerald-800",
  "bg-sky-100 text-sky-800",
  "bg-amber-100 text-amber-800",
  "bg-violet-100 text-violet-800",
  "bg-rose-100 text-rose-800",
  "bg-teal-100 text-teal-800",
];

function pickColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % PALETTE.length;
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

function getInitials(label: string): string {
  const clean = label.trim();
  if (!clean) return "?";
  const words = clean.split(/[\s@._-]+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

interface AvatarCircleProps {
  label: string;
  size?: "sm" | "md" | "lg";
  ring?: boolean;
}

const SIZE_CLASSES = {
  sm: "h-7 w-7 text-[11px]",
  md: "h-9 w-9 text-xs",
  lg: "h-10 w-10 text-sm",
};

export function AvatarCircle({
  label,
  size = "md",
  ring = false,
}: AvatarCircleProps) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${SIZE_CLASSES[size]} ${pickColor(
        label
      )} ${ring ? "ring-2 ring-[#00a76f]/40 ring-offset-2" : ""}`}
    >
      {getInitials(label)}
    </span>
  );
}
