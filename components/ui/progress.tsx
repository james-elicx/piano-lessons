import type { ReactNode } from "react";

const percent = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 100);

/** `value` is 0 to 1. */
export function ProgressBar({
  value,
  label,
  className = "",
}: {
  value: number;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent(value)}
      className={`h-1.5 overflow-hidden rounded-full bg-line ${className}`}
    >
      <div className="h-full rounded-full bg-ink" style={{ width: `${percent(value)}%` }} />
    </div>
  );
}

/** `value` is 0 to 1. `children` sit in the middle, for example "3/8". */
export function ProgressRing({
  value,
  label,
  size = 44,
  children,
}: {
  value: number;
  label: string;
  size?: number;
  children?: ReactNode;
}) {
  const share = percent(value);
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuenow={share}
      className="relative inline-grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="22" cy="22" r="20" fill="none" strokeWidth="3" className="stroke-line" />
        {share > 0 && (
          <circle
            cx="22"
            cy="22"
            r="20"
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={`${share} 100`}
            className="stroke-ink"
          />
        )}
      </svg>
      <span className="relative text-sm font-medium tabular-nums">{children}</span>
    </span>
  );
}
