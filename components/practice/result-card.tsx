"use client";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { Advice, LessonStep, NextAction } from "@/lib/lesson";
import type { PassSummary } from "@/lib/practice/types";
import { actionLabel } from "./labels";

const percent = (share: number) => `${Math.round(share * 100)}%`;

function Figure({ label, value, goal }: { label: string; value: string; goal?: string }) {
  return (
    <div>
      <dt className="text-sm text-faint">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
      {goal && <dd className="text-sm text-faint">Goal {goal}</dd>}
    </div>
  );
}

/** What happened in the pass that just ended, and the one thing to do next. */
export function ResultCard({
  advice,
  step,
  steps,
  onAction,
}: {
  advice: Advice;
  step: LessonStep;
  steps: readonly LessonStep[];
  onAction: (action: NextAction) => void;
}) {
  const { summary } = advice;
  const [first, ...others] = advice.actions;
  return (
    <section
      aria-live="polite"
      className="w-full max-w-3xl rounded-card border border-line bg-panel p-5 shadow-2xl shadow-black/60 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-4">
        <div className="max-w-md min-w-60 flex-1">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            {advice.passed && (
              <span className="text-good">
                <Icon name="check" size={24} />
              </span>
            )}
            {advice.headline}
          </h2>
          <p className="mt-1.5 text-soft">{advice.detail}</p>
        </div>
        {summary.mode !== "listen" && (
          <dl className="flex gap-8">
            <Figure
              label="Right notes"
              value={percent(summary.accuracy)}
              goal={percent(step.goal.accuracy)}
            />
            <Figure
              label={summary.mode === "wait" ? "Rhythm" : "In time"}
              value={percent(summary.timing)}
              goal={step.goal.timing ? percent(step.goal.timing) : undefined}
            />
          </dl>
        )}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button variant="primary" shortcut="Enter" onClick={() => onAction(first)}>
          {actionLabel(first, step, steps)}
        </Button>
        {others.slice(0, 2).map((action) => (
          <Button key={JSON.stringify(action)} onClick={() => onAction(action)}>
            {actionLabel(action, step, steps)}
          </Button>
        ))}
        {summary.mode === "wait" && (
          <p className="ml-auto text-sm text-faint">Play the first note to go again</p>
        )}
      </div>
    </section>
  );
}

/** The engine has nothing to judge while the app plays, but hearing a passage still counts. */
export function listenedSummary(
  step: Pick<LessonStep, "hands" | "startBeat" | "endBeat">,
  speed: number,
): PassSummary {
  const none = { expected: 0, hit: 0, onTime: 0, meanDeltaMs: null };
  return {
    mode: "listen",
    hands: step.hands,
    speed,
    startBeat: step.startBeat,
    endBeat: step.endBeat,
    expected: 0,
    hit: 0,
    missed: 0,
    wrong: 0,
    accuracy: 1,
    timing: 1,
    meanDeltaMs: 0,
    spreadMs: 0,
    tendency: "steady",
    byHand: { left: none, right: none },
    measures: [],
    weakestMeasure: null,
  };
}
