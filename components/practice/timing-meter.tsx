"use client";

import type { NoteResult } from "@/lib/practice/types";

/** The meter reaches this many times the "good" distance to each side. */
const REACH = 3;
const SHOWN = 14;

const words = ({ deltaMs, judgement }: NoteResult, ownPace: boolean) => {
  if (deltaMs === null) return "";
  if (judgement === "good") return ownPace ? "Even" : "On the beat";
  return `${Math.round(Math.abs(deltaMs) / 5) * 5} ms ${deltaMs < 0 ? "early" : "late"}`;
};

/** Where the last notes fell around the beat. Position carries the meaning, colour supports it. */
export function TimingMeter({
  results,
  ownPace,
}: {
  results: readonly NoteResult[];
  /** Judged against the learner's own pace, not a beat. */
  ownPace: boolean;
}) {
  const recent = results.filter((result) => result.deltaMs !== null).slice(-SHOWN);
  const last = recent.at(-1);
  const place = ({ deltaMs, goodWithinMs }: NoteResult) => {
    const share = (deltaMs ?? 0) / (goodWithinMs || 100) / REACH;
    return 50 + Math.max(-1, Math.min(1, share)) * 48;
  };

  return (
    <div className="flex items-center gap-3" aria-label="Timing">
      <span className="text-sm text-faint">Early</span>
      <div className="relative h-7 w-44 rounded-full bg-raised lg:w-60">
        <div className="absolute inset-y-1 left-1/2 w-[32%] -translate-x-1/2 rounded-full bg-good/15" />
        <div className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-soft" />
        {recent.map((result, i) => (
          <span
            key={results.length - recent.length + i}
            className={`absolute top-1/2 h-4 w-1 -translate-1/2 rounded-full ${result.judgement === "good" ? "bg-good" : "bg-drift"}`}
            style={{
              left: `${place(result)}%`,
              opacity: 0.2 + (0.8 * (i + 1)) / recent.length,
              height: i === recent.length - 1 ? 22 : undefined,
            }}
          />
        ))}
      </div>
      <span className="text-sm text-faint">Late</span>
      <output className="w-28 text-sm font-medium tabular-nums text-soft">
        {last ? words(last, ownPace) : ""}
      </output>
    </div>
  );
}
