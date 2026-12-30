import type { Score } from "@/lib/score/types";
import { analyseBars, type Bar, difficultyOf, isSilent, samePrint } from "./analyse";
import { barRange, capital, endOf, ordinal } from "./bars";
import { type Span, splitIntoSpans } from "./sections";
import { type Passage, planSteps } from "./steps";
import type { Lesson, LessonSection } from "./types";

/** Turns a score into passages and the steps to learn them. The same score gives the same ids. */
export function buildLesson(score: Score): Lesson {
  const bars = analyseBars(score);
  if (bars.every(isSilent)) return { sections: [], steps: [] };

  const passages: Passage[] = [];
  for (const span of splitIntoSpans(score, bars)) {
    const own = bars.slice(span.first, span.last + 1);
    const original = passages.find((other) => !other.sameAs && sameNotes(bars, other, span));
    passages.push({
      ...span,
      id: `bars-${span.first}-${span.last}`,
      difficulty: difficultyOf(score, own),
      sameAs: original?.id ?? null,
    });
  }

  const steps = planSteps(score, bars, passages);
  const sections = passages.map((passage, index): LessonSection => ({
    id: passage.id,
    title: sectionTitle(score, passage),
    startMeasure: passage.first,
    endMeasure: passage.last,
    startBeat: score.measures[passage.first].onset,
    endBeat: endOf(score.measures[passage.last]),
    sameAs: passage.sameAs,
    difficulty: passage.difficulty,
    steps: steps[index],
  }));
  return { sections, steps: steps.flat() };
}

function sameNotes(bars: readonly Bar[], a: Span, b: Span) {
  const length = a.last - a.first;
  if (length !== b.last - b.first) return false;
  for (let i = 0; i <= length; i++)
    if (!samePrint(bars[a.first + i], bars[b.first + i])) return false;
  return true;
}

function sectionTitle(score: Score, { first, last, sameAs }: Passage) {
  const title = capital(barRange(score, first, last));
  if (sameAs) return `${title}, repeat`;
  const { pass } = score.measures[first];
  return pass > 1 ? `${title}, ${ordinal(pass)} time` : title;
}
