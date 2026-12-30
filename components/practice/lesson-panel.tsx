"use client";

import { useEffect, useRef } from "react";
import { Icon, type IconName } from "@/components/ui/icon";
import type { Lesson, LessonStep, PieceProgress } from "@/lib/lesson";

const STEP_ICON = (step: LessonStep): IconName => {
  if (step.kind === "listen") return "listen";
  if (step.mode === "tempo") return "tempo";
  if (step.hands === "left") return "hand-left";
  if (step.hands === "right") return "hand-right";
  return "hands-both";
};

/** The whole lesson, for finding your place or choosing something else. Any step can be opened. */
export function LessonPanel({
  lesson,
  progress,
  current,
  onChoose,
}: {
  lesson: Lesson;
  progress: PieceProgress;
  current: LessonStep;
  onChoose: (step: LessonStep) => void;
}) {
  const performing = lesson.steps.filter((step) => step.kind === "perform");
  const groups = [
    ...lesson.sections.map((section) => ({
      id: section.id,
      title: section.title,
      steps: section.steps.filter((step) => step.kind !== "perform"),
    })),
    ...(performing.length ? [{ id: "whole", title: "The whole piece", steps: performing }] : []),
  ].filter((group) => group.steps.length);

  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // The list lives in a popover: bring the current step into view each time it opens.
    const popover = list.current?.closest("[popover]");
    const reveal = () =>
      list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "center" });
    popover?.addEventListener("toggle", reveal);
    return () => popover?.removeEventListener("toggle", reveal);
  }, []);

  return (
    <ol
      ref={list}
      className="max-h-[min(70dvh,40rem)] space-y-4 overflow-y-auto overscroll-contain p-3"
    >
      {groups.map((group) => {
        const done = group.steps.filter((step) => progress.steps[step.id]?.passed).length;
        return (
          <li key={group.id}>
            <div className="flex items-baseline justify-between px-2">
              <h3 className="font-semibold">{group.title}</h3>
              <span className="text-[13px] text-faint tabular-nums">
                {done} of {group.steps.length}
              </span>
            </div>
            <ol className="mt-1">
              {group.steps.map((step) => {
                const passed = progress.steps[step.id]?.passed;
                return (
                  <li key={step.id}>
                    <button
                      type="button"
                      aria-current={step.id === current.id ? "step" : undefined}
                      onClick={() => onChoose(step)}
                      className="flex min-h-9 w-full pointer-coarse:min-h-11 items-center gap-2.5 rounded-control px-2 text-left text-soft hover:bg-raised hover:text-ink aria-[current=step]:bg-raised aria-[current=step]:text-ink"
                    >
                      <Icon name={STEP_ICON(step)} size={18} />
                      <span className="flex-1">{step.title}</span>
                      {passed && (
                        <span className="text-good">
                          <Icon name="check" size={18} />
                          <span className="sr-only">Done</span>
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}
