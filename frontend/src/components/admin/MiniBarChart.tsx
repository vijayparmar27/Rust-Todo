interface MiniBarChartProps {
  values: number[];
  color: string;
}

export function MiniBarChart({ values, color }: MiniBarChartProps) {
  const safe = values.length > 0 ? values : [2, 3, 2, 4, 3];
  const max = Math.max(...safe, 1);

  return (
    <svg
      width="64"
      height="42"
      viewBox="0 0 64 42"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {safe.slice(0, 8).map((val, idx) => {
        const barWidth = 5;
        const gap = 3;
        const height = Math.max(6, Math.round((val / max) * 38));
        const x = idx * (barWidth + gap);
        const y = 40 - height;
        return (
          <rect
            key={idx}
            x={x}
            y={y}
            width={barWidth}
            height={height}
            rx={2.5}
            fill={color}
          />
        );
      })}
    </svg>
  );
}
