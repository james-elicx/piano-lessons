import type { PerformedMeasure, Score } from "@/lib/score/types";
import { BEAT_EPSILON, measureIndexAt, timeSignatureAt } from "@/lib/score/time";

/** A bar shorter than its time signature that leads into the next one. */
export function isPickup(score: Score, index: number): boolean {
  if (index >= score.measures.length - 1 || !isShort(score, index)) return false;
  // Elsewhere than at the start, a short bar completed by another short one is a phrase ending
  // followed by its pickup, as at a repeat sign in the middle of a bar.
  return index === 0 || (isShort(score, index - 1) && !isPickup(score, index - 1));
}

function isShort(score: Score, index: number) {
  const measure = score.measures[index];
  const { beats, beatType } = timeSignatureAt(score, measure.onset);
  return measure.length < (beats * 4) / beatType - BEAT_EPSILON;
}

/** Performed measure indexes covered by a range of beats, inclusive. */
export function measuresIn(score: Score, startBeat: number, endBeat: number) {
  const first = measureIndexAt(score, startBeat);
  const last = Math.max(first, measureIndexAt(score, endBeat - 2 * BEAT_EPSILON));
  return { first, last };
}

export const endOf = (measure: PerformedMeasure) => measure.onset + measure.length;

/** Pickups and split bars are often numbered 0, X1 or not at all: those mean nothing on paper. */
function printed(measure: PerformedMeasure): string | null {
  return /^\d+[a-z]?$/i.test(measure.number) && Number(measure.number) !== 0
    ? measure.number
    : null;
}

/** "bars 1–4", "bar 5", "bars 5–7 and 9". Follows the page, so a skipped first ending is left out. */
export function barRange(score: Score, first: number, last: number): string {
  const runs: { from: string; to: string }[] = [];
  for (const measure of score.measures.slice(first, last + 1)) {
    const number = printed(measure);
    const run = runs.at(-1);
    if (number === null || run?.to === number) continue;
    if (run && Number(number) === Number(run.to) + 1) run.to = number;
    else runs.push({ from: number, to: number });
  }
  if (!runs.length) return barName(score, first);
  const parts = runs.map(({ from, to }) => (from === to ? from : `${from}–${to}`));
  const single = runs.length === 1 && runs[0].from === runs[0].to;
  const list =
    parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return `${single ? "bar" : "bars"} ${list}`;
}

/** One bar as a teacher would name it. `within` decides whether "the second time" is needed. */
export function barName(
  score: Score,
  index: number,
  within?: { first: number; last: number },
): string {
  const measure = score.measures[index];
  const number = printed(measure);
  if (number === null) {
    const next = score.measures.slice(index + 1).find((other) => printed(other) !== null);
    return next ? `the pickup to bar ${next.number}` : "the last bar";
  }
  const playedTwice =
    within &&
    score.measures
      .slice(within.first, within.last + 1)
      .some((other) => other.index !== index && other.sourceIndex === measure.sourceIndex);
  return `bar ${number}${playedTwice ? ` the ${ordinal(measure.pass)} time` : ""}`;
}

/** "bar 8", "bars 3–5" or "bars 3 and 6". */
export function barList(
  score: Score,
  indexes: readonly number[],
  within?: { first: number; last: number },
): string {
  const consecutive = indexes.every((index, i) => !i || index === indexes[i - 1] + 1);
  if (indexes.length > 2 && consecutive) return barRange(score, indexes[0], indexes.at(-1)!);
  const names = indexes.map((index) => barName(score, index, within));
  if (names.length === 1) return names[0];
  const list = `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return names.every((name) => /^bar \S+$/.test(name))
    ? `bars ${list.replaceAll("bar ", "")}`
    : list;
}

export const ordinal = (n: number) => ["first", "second", "third", "fourth"][n - 1] ?? `${n}th`;

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
