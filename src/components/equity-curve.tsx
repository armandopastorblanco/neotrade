import { useI18n } from "@/lib/i18n";

export function EquityCurve({ points, label }: { points: number[]; label?: string }) {
  const { m } = useI18n();
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const path = points
    .map((p, i) => {
      const x = (i / Math.max(1, points.length - 1)) * 100;
      const y = 38 - ((p - min) / range) * 36;
      return `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");

  return (
    <svg
      viewBox="0 0 100 40"
      preserveAspectRatio="none"
      className="h-24 w-full md:h-32"
      role="img"
      aria-label={label ?? m.dashboard.curveLabel}
    >
      <path d={`${path} L100 40 L0 40 Z`} className="fill-primary/12" />
      <path
        d={path}
        fill="none"
        className="stroke-primary"
        strokeWidth="2"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
