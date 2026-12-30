import type { PassSummary } from "@/lib/practice/types";
import type { Lesson, LessonStep, PieceProgress, StepProgress } from "./types";

const BEAT_TOLERANCE = 0.01;
const SPEED_TOLERANCE = 0.02;

export const emptyProgress = (pieceId: string): PieceProgress => ({
  pieceId,
  steps: {},
  lastStepId: null,
});

/** Whether the pass practised what the step asks for, however well it went. */
export function matchesStep(step: LessonStep, summary: PassSummary): boolean {
  if (!sameMaterial(step, summary)) return false;
  // Hearing a passage slowly is still hearing it, and in wait mode the learner sets the pace.
  return step.mode !== "tempo" || summary.speed >= step.speed - SPEED_TOLERANCE;
}

/** The step's bars, hands and mode, at any speed. */
export function sameMaterial(step: LessonStep, summary: PassSummary): boolean {
  return (
    summary.mode === step.mode &&
    (summary.hands === step.hands || step.mode === "listen") &&
    Math.abs(summary.startBeat - step.startBeat) < BEAT_TOLERANCE &&
    Math.abs(summary.endBeat - step.endBeat) < BEAT_TOLERANCE
  );
}

export function meetsGoal(step: LessonStep, summary: PassSummary): boolean {
  if (summary.mode === "listen") return true;
  return (
    summary.accuracy >= step.goal.accuracy &&
    (summary.mode !== "tempo" || summary.timing >= step.goal.timing)
  );
}

export function recordPass(
  progress: PieceProgress,
  step: LessonStep,
  summary: PassSummary,
  now: number,
): PieceProgress {
  const before: StepProgress = progress.steps[step.id] ?? {
    passes: 0,
    passed: false,
    bestAccuracy: 0,
    bestTiming: 0,
    lastPlayedAt: now,
  };
  const after: StepProgress = { ...before, lastPlayedAt: now };
  // Easier practice, such as a slower run or two bars on their own, helps but does not count.
  if (matchesStep(step, summary)) {
    after.passes += meetsGoal(step, summary) ? 1 : 0;
    after.passed = before.passed || after.passes >= step.goal.passes;
    after.bestAccuracy = Math.max(before.bestAccuracy, summary.accuracy);
    after.bestTiming = Math.max(before.bestTiming, summary.timing);
  }
  return {
    ...progress,
    steps: { ...progress.steps, [step.id]: after },
    lastStepId: step.id,
  };
}

const isPassed = (progress: PieceProgress, step: LessonStep) =>
  progress.steps[step.id]?.passed ?? false;

/** Share of steps passed, 0 to 1. */
export function lessonProgress(lesson: Lesson, progress: PieceProgress): number {
  if (!lesson.steps.length) return 0;
  return lesson.steps.filter((step) => isPassed(progress, step)).length / lesson.steps.length;
}

/** Where to carry on: the step practised last unless it is passed, otherwise the first one open. */
export function resumeStep(lesson: Lesson, progress: PieceProgress): LessonStep {
  const last = lesson.steps.find(({ id }) => id === progress.lastStepId);
  if (last && !isPassed(progress, last)) return last;
  return nextStep(lesson, progress) ?? lesson.steps[lesson.steps.length - 1];
}

/** The first step still to pass, or null when the lesson is done. */
export function nextStep(lesson: Lesson, progress: PieceProgress): LessonStep | null {
  return lesson.steps.find((step) => !isPassed(progress, step)) ?? null;
}

/** Where to go from a step: onwards first, then back to anything that was skipped. */
export function stepAfter(
  lesson: Lesson,
  progress: PieceProgress,
  step: LessonStep,
): LessonStep | null {
  const index = lesson.steps.findIndex(({ id }) => id === step.id);
  return (
    lesson.steps.slice(index + 1).find((later) => !isPassed(progress, later)) ??
    nextStep(lesson, progress)
  );
}
