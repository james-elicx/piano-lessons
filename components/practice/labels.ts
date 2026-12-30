import type { Lesson, LessonStep, NextAction } from "@/lib/lesson";
import type { NoteGroup } from "@/lib/score/time";
import { groupByOnset, inHand, pulseLength, TempoMap, timeSignatureAt } from "@/lib/score/time";
import type { HandSelection, Score } from "@/lib/score/types";

/** What a metronome would show: felt pulses per minute, not quarter notes. */
export function pulsesPerMinute(score: Score, tempo: TempoMap, beat: number, speed: number) {
  return Math.round((tempo.bpmAt(beat) * speed) / pulseLength(timeSignatureAt(score, beat)));
}

/** One bar of clicks before playing in time. */
export function pulsesPerBar(score: Score, beat: number) {
  const time = timeSignatureAt(score, beat);
  return Math.max(2, Math.round((time.beats * 4) / time.beatType / pulseLength(time)));
}

/** The moments a learner has to play, in order. */
export function momentsIn(
  score: Score,
  hands: HandSelection,
  startBeat: number,
  endBeat: number,
): NoteGroup[] {
  return groupByOnset(
    score.notes.filter(
      (note) =>
        !note.grace &&
        inHand(note.hand, hands) &&
        note.onset >= startBeat - 1e-4 &&
        note.onset < endBeat - 1e-4,
    ),
  );
}

export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** Which bars a step is about: "Bars 1–4" or "Whole piece". */
export const placeOf = (lesson: Lesson, step: LessonStep) =>
  step.kind === "perform"
    ? "Whole piece"
    : (lesson.sections.find(({ id }) => id === step.sectionId)?.title ?? "");

const percent = (speed: number) => `${Math.round(speed * 100)}%`;

export function actionLabel(action: NextAction, step: LessonStep, steps: readonly LessonStep[]) {
  switch (action.type) {
    case "next-step": {
      if (action.stepId === step.id) return "Back to the full step";
      const next = steps.find((candidate) => candidate.id === action.stepId);
      return next ? `Next: ${next.title}` : "Next step";
    }
    case "repeat":
      return "Play it again";
    case "slower":
      return `Slower, ${percent(action.speed)}`;
    case "faster":
      return `Faster, ${percent(action.speed)}`;
    case "one-hand":
      return action.hands === "left" ? "Left hand alone" : "Right hand alone";
    case "focus-bars":
      return `Work on ${action.label.charAt(0).toLowerCase()}${action.label.slice(1)}`;
    case "finished":
      return "Back to your pieces";
  }
}
