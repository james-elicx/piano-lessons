import type { Hand, Score } from "@/lib/score/types";
import { BEAT_EPSILON, pulseLength, timeSignatureAt } from "@/lib/score/time";
import { type Bar, HANDS, loadOf, isSilent, samePrint } from "./analyse";

/** Performed measure indexes, inclusive. */
export interface Span {
  first: number;
  last: number;
}

const LONGEST = 8;

/**
 * Cuts the piece into passages to learn one at a time. Every way of cutting it is scored on
 * whether each passage has a comfortable length and whether each cut falls where the music
 * breathes, and the cheapest wins.
 */
export function splitIntoSpans(score: Score, bars: readonly Bar[]): Span[] {
  const strengths = cutStrengths(score, bars);
  const fullBars = bars.filter((bar) => !bar.pickup).length;
  // best[i]: cheapest way to cut the first i bars, and where its last passage starts.
  const best: { cost: number; from: number }[] = [{ cost: 0, from: 0 }];

  for (let end = 1; end <= bars.length; end++) {
    let choice = { cost: Infinity, from: end - 1 };
    for (let from = end - 1; from >= 0; from--) {
      const passage = bars.slice(from, end);
      const length = passage.filter((bar) => !bar.pickup).length;
      if (length > LONGEST && choice.cost < Infinity) break;
      const cost =
        best[from].cost +
        passageCost(score, passage, length, fullBars) +
        (end < bars.length ? 0.8 - strengths[end] : 0);
      if (cost < choice.cost - 1e-9) choice = { cost, from };
    }
    best.push(choice);
  }

  const spans: Span[] = [];
  for (let end = bars.length; end > 0; end = best[end].from)
    spans.unshift({ first: best[end].from, last: end - 1 });
  return spans;
}

function passageCost(score: Score, passage: readonly Bar[], length: number, fullBars: number) {
  const load = loadOf(score, passage);
  const target = comfortableLength(load, passage, fullBars);

  let cost = Math.abs(Math.log2(Math.max(length, 0.5) / target)) * 1.5;
  if (length % 4) cost += length % 2 ? 0.6 : 0.25;
  if (length > target && load >= 2.5) cost += (length - target) * 0.5;
  // Dense music at a slow tempo is long to work through, however few the bars.
  const total = passage.reduce((sum, bar) => sum + bar.seconds, 0);
  if (load >= 2.2) cost += Math.max(0, total - 18) * 0.08;
  if (length < 2) cost += 20;
  if (passage.every(isSilent)) cost += 20;
  if (passage.at(-1)!.pickup) cost += 6;
  return cost;
}

/** Bars a learner can hold in mind: many when they are easy, few when they are dense. */
function comfortableLength(load: number, passage: readonly Bar[], fullBars: number) {
  // A short piece in one or two bites would leave nothing to build up, and a long hard one cut
  // into pairs of bars would never end.
  const easiest = fullBars > 16 ? 8 : 4;
  const hardest = fullBars > 32 ? 4 : 2;
  const blend = (from: number, to: number) => Math.min(1, Math.max(0, (load - from) / (to - from)));
  const target = easiest * (4 / easiest) ** blend(1.2, 1.6) * (hardest / 4) ** blend(4, 4.6);

  const full = passage.filter((bar) => !bar.pickup);
  const seconds = full.reduce((sum, bar) => sum + bar.seconds, 0) / Math.max(1, full.length);
  // Bars of 3/8 or fast 2/4 hold little, so a phrase spans more of them.
  return seconds > 0 && seconds < 1.2 ? Math.min(LONGEST, target * 2) : target;
}

/** How natural it is to start a passage at each bar. Negative when the cut would hurt. */
function cutStrengths(score: Score, bars: readonly Bar[]): number[] {
  const repeats = repeatStrengths(bars);
  return bars.map((_, index) => {
    if (!index) return 0;
    return (
      (score.measures[index].sectionStart ? 5 : 0) +
      repeats[index] +
      phraseEnd(score, bars, index) +
      (handsAround(bars, index - 2) === handsAround(bars, index) ? 0 : 0.8) -
      (heldInto(score, index) ? 1.5 : 0)
    );
  });
}

/** Which hands play in two bars, to notice one falling silent or joining in. */
const handsAround = (bars: readonly Bar[], from: number) =>
  HANDS.map((hand) =>
    bars.slice(Math.max(0, from), from + 2).some((bar) => bar.print[hand]),
  ).join();

/** Where a longer run of bars comes back, both times should be cut the same way. */
function repeatStrengths(bars: readonly Bar[]): number[] {
  const strengths = bars.map(() => 0);
  const raise = (index: number, value: number) => {
    if (index < bars.length) strengths[index] = Math.max(strengths[index], value);
  };
  for (let a = 0; a < bars.length; a++) {
    for (let b = a + 1; b < bars.length; b++) {
      if (!samePrint(bars[a], bars[b])) continue;
      if (a > 0 && samePrint(bars[a - 1], bars[b - 1])) continue;
      let length = 1;
      while (
        b + length < bars.length &&
        a + length < b &&
        samePrint(bars[a + length], bars[b + length])
      )
        length++;
      const kinds = new Set(bars.slice(a, a + length).map(({ print }) => JSON.stringify(print)));
      // One figure going round and round says nothing about form.
      if (length < 2 || kinds.size < 2) continue;
      const value = Math.min(1.5, length * 0.25);
      raise(a, value);
      raise(b, value);
      if (length % 4 === 0) {
        raise(a + length, value);
        raise(b + length, value);
      }
    }
  }
  return strengths;
}

/** A long note or a rest in the melody before the bar line, more so when both hands are silent. */
function phraseEnd(score: Score, bars: readonly Bar[], index: number): number {
  const barline = score.measures[index].onset;
  const pulse = pulseLength(timeSignatureAt(score, barline - BEAT_EPSILON * 2));
  const melodyIn = (bar: Bar) => (bar.moments.right.length ? bar.moments.right : bar.moments.left);
  const before = melodyIn(bars[index - 1]);
  const after = melodyIn(bars[index]);
  if (!before.length) return after.length ? 1 : 0;

  const onsets = [...before.map((group) => group.beat), after[0]?.beat ?? barline + pulse * 2];
  const gaps = onsets.slice(1).map((beat, i) => beat - onsets[i]);
  const usual = Math.max(pulse / 2, Math.min(...gaps));
  const across = gaps.at(-1)!;
  // The phrase may also end inside the bar, with the next one starting on its last beat.
  const inside = Math.max(0, ...gaps.slice(0, -1).slice(-2)) * 0.7;
  const long = Math.max(across, inside);
  const weight = long >= pulse * 1.5 ? Math.min(1.2, 0.4 * Math.log2(long / usual) + 0.3) : 0;

  const sounding = [bars[index - 1].moments.right, bars[index - 1].moments.left]
    .flat()
    .flatMap((group) => group.notes)
    .some((note) => note.onset + note.duration > barline - pulse / 4);
  return Math.max(0, weight) + (sounding ? 0 : 0.5);
}

function heldInto(score: Score, index: number) {
  const barline = score.measures[index].onset;
  return score.notes.some(
    (note) =>
      note.onset < barline - BEAT_EPSILON &&
      note.onset + note.duration > barline + BEAT_EPSILON * 10,
  );
}

/** The earlier stretch of bars most like this one, so a teacher can say what changed. */
export interface Likeness {
  /** First bar of the earlier stretch. */
  from: number;
  /** Bars of this passage where the given hands play something else. */
  changed: number[];
}

export function closestEarlier(
  bars: readonly Bar[],
  { first, last }: Span,
  hands: readonly Hand[],
): Likeness | null {
  const length = last - first + 1;
  let closest: Likeness | null = null;
  for (let from = 0; from + length <= first; from++) {
    const changed = bars
      .slice(first, last + 1)
      .filter((bar, i) => hands.some((hand) => bar.print[hand] !== bars[from + i].print[hand]))
      .map((bar) => bar.index);
    if (!closest || changed.length < closest.changed.length) closest = { from, changed };
  }
  return closest;
}
