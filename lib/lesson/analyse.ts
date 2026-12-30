import type { Hand, HandSelection, Score, ScoreNote } from "@/lib/score/types";
import { BEAT_EPSILON, groupByOnset, inHand, TempoMap, type NoteGroup } from "@/lib/score/time";
import { endOf, isPickup } from "./bars";

export const HANDS: readonly Hand[] = ["right", "left"];
export const otherHand = (hand: Hand): Hand => (hand === "right" ? "left" : "right");

/** One performed bar, reduced to what matters for teaching it. Decorations are left out. */
export interface Bar {
  index: number;
  pickup: boolean;
  seconds: number;
  /** What each hand plays, by moment. */
  moments: Record<Hand, NoteGroup[]>;
  /** Equal for two bars with the same keys at the same places. "" for a silent hand. */
  print: Record<Hand, string>;
}

export function analyseBars(score: Score): Bar[] {
  const tempo = new TempoMap(score.tempos);
  const byMeasure: ScoreNote[][] = score.measures.map(() => []);
  for (const note of score.notes) if (!note.grace) byMeasure[note.measure]?.push(note);

  return score.measures.map((measure, index) => {
    const part = (hand: Hand) => byMeasure[index].filter((note) => note.hand === hand);
    const print = (hand: Hand) =>
      part(hand)
        .map((note) => `${Math.round((note.onset - measure.onset) * 100)}:${note.midi}`)
        .join(" ");
    return {
      index,
      pickup: isPickup(score, index),
      seconds: tempo.toSeconds(endOf(measure)) - tempo.toSeconds(measure.onset),
      moments: { right: groupByOnset(part("right")), left: groupByOnset(part("left")) },
      print: { right: print("right"), left: print("left") },
    };
  });
}

export const samePrint = (a: Bar, b: Bar) =>
  a.print.right === b.print.right && a.print.left === b.print.left;

export const isSilent = (bar: Bar) => !bar.print.right && !bar.print.left;

export const momentsOf = (bars: readonly Bar[], hand: Hand) =>
  bars.flatMap((bar) => bar.moments[hand]);

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const mean = (values: number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

const top = (group: NoteGroup) => Math.max(...group.notes.map((note) => note.midi));
const bottom = (group: NoteGroup) => Math.min(...group.notes.map((note) => note.midi));

export const spanOf = (group: NoteGroup) => top(group) - bottom(group);

/** How far the whole hand has to travel between two moments, in semitones. */
export function travel(from: NoteGroup, to: NoteGroup) {
  return Math.min(Math.abs(top(to) - top(from)), Math.abs(bottom(to) - bottom(from)));
}

/** Moments the hand has to leap to: far away, and outside the keys it has just been covering. */
export function leaps(moments: readonly NoteGroup[], atLeast: number): NoteGroup[] {
  return moments.filter((group, i) => {
    if (!i || travel(moments[i - 1], group) < atLeast) return false;
    const recent = moments.slice(Math.max(0, i - 6), i);
    return (
      top(group) > Math.max(...recent.map(top)) || bottom(group) < Math.min(...recent.map(bottom))
    );
  });
}

/** A note three times as long as the one after it, such as a dotted quarter and an eighth. */
export function hasDottedNote(bar: Bar, hands: HandSelection): boolean {
  return HANDS.filter((hand) => inHand(hand, hands)).some((hand) =>
    bar.moments[hand].some((group, i, all) => {
      if (i + 2 > all.length) return false;
      const length = all[i + 1].beat - group.beat;
      const next = Math.min(...all[i + 1].notes.map((note) => note.duration));
      const held = Math.max(...group.notes.map((note) => note.duration));
      return Math.abs(length - 3 * next) < 0.02 && held >= length * 0.9;
    }),
  );
}

const SHARPS = "FCGDAEB";

function fifthsAt(score: Score, beat: number) {
  let fifths = 0;
  for (const key of score.keySignatures) {
    if (key.onset > beat + BEAT_EPSILON) break;
    fifths = key.fifths;
  }
  return fifths;
}

/** Whether a note is written with an accidental the key signature does not have. */
function altered(score: Score, note: ScoreNote) {
  const fifths = fifthsAt(score, note.onset);
  const step = note.name[0];
  const sign = note.name.slice(1).replace(/-?\d+$/, "");
  const inKey =
    fifths >= 0
      ? SHARPS.indexOf(step) < fifths
        ? "#"
        : ""
      : SHARPS.indexOf(step) >= 7 + fifths
        ? "b"
        : "";
  return sign !== inKey;
}

/** Load on one hand at full speed: 0 is a slow single line under the fingers, 3 and up is hard. */
export function handLoad(score: Score, bars: readonly Bar[], hand: Hand): number {
  const moments = momentsOf(bars, hand);
  if (!moments.length) return 0;

  const played = bars.filter((bar) => bar.moments[hand].length && !bar.pickup);
  const rates = (played.length ? played : bars).map(
    (bar) => bar.moments[hand].length / Math.max(bar.seconds, 0.1),
  );
  const rate = (mean(rates) + Math.max(...rates)) / 2;
  const chord = mean(moments.map((group) => group.notes.length));
  const span = Math.max(...moments.map(spanOf));
  const jumps = leaps(moments, 8).length;
  const notes = moments.flatMap((group) => group.notes);
  const accidentals = notes.filter((note) => altered(score, note)).length / notes.length;

  return (
    clamp((rate - 1) * 0.5, 0, 3.5) +
    clamp((chord - 1) * 0.4, 0, 1) +
    clamp((span - 7) * 0.08, 0, 0.8) +
    clamp((jumps / moments.length) * 1.5, 0, 1) +
    clamp(accidentals * 1.5, 0, 0.6)
  );
}

/**
 * How much the hands play against each other: 0 when one hand's rhythm sits inside the other's, up
 * to 0.5 when they alternate note by note. Handing a line from one hand to the other counts little.
 */
export function independence(bars: readonly Bar[]): number {
  let switches = 0;
  let total = 0;
  for (const { moments } of bars) {
    if (!moments.right.length || !moments.left.length) continue;
    const alone = [
      ...moments.right.filter((group) => !coincides(group, moments.left)),
      ...moments.left.filter((group) => !coincides(group, moments.right)),
    ];
    const together = moments.right.filter((group) => coincides(group, moments.left));
    const order = [
      ...alone.map(({ beat, notes }) => ({ beat, who: notes[0].hand })),
      ...together.map(({ beat }) => ({ beat, who: "both" as const })),
    ].sort((a, b) => a.beat - b.beat);
    total += order.length;
    switches += order.filter(
      ({ who }, i) => i > 0 && who !== "both" && order[i - 1].who === otherHand(who),
    ).length;
  }
  return total ? switches / total / 2 : 0;
}

export const coincides = (group: NoteGroup, others: readonly NoteGroup[]) =>
  others.some((other) => Math.abs(other.beat - group.beat) < BEAT_EPSILON);

export type Difficulty = 1 | 2 | 3 | 4 | 5;

export const difficultyOf = (score: Score, bars: readonly Bar[]) =>
  clamp(Math.round(loadOf(score, bars)), 1, 5) as Difficulty;

/** The same scale as difficulty, unrounded. */
export function loadOf(score: Score, bars: readonly Bar[]): number {
  const loads = HANDS.map((hand) => handLoad(score, bars, hand));
  const fifths = Math.abs(fifthsAt(score, score.measures[bars[0].index].onset));
  return (
    0.75 +
    Math.max(...loads) +
    0.35 * Math.min(...loads) +
    clamp(independence(bars) * 2.5, 0, 1) +
    clamp((fifths - 1) * 0.15, 0, 0.6)
  );
}
