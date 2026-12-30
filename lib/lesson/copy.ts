import type { Hand, Score } from "@/lib/score/types";
import {
  type Bar,
  coincides,
  hasDottedNote,
  independence,
  leaps,
  momentsOf,
  otherHand,
  spanOf,
  travel,
} from "./analyse";
import { barList, barName, barRange, capital } from "./bars";
import type { Likeness, Span } from "./sections";

/**
 * What a teacher would point out. Every sentence states something checked against the notes; when
 * nothing stands out it says so plainly rather than inventing a tip.
 */

/** For each hand, the first bar of an earlier stretch with exactly the same notes. */
export type KnownHands = Record<Hand, number | null>;

const HAND_TITLE: Record<Hand, string> = { right: "Right hand", left: "Left hand" };

export const handTitle = (hand: Hand) => HAND_TITLE[hand];

export function listenText(score: Score, span: Span, like: Likeness | null, pickup: boolean) {
  const length = span.last - span.first + 1;
  if (like && like.changed.length <= length / 3) {
    const earlier = barRange(score, like.from, like.from + length - 1);
    return `This is close to ${earlier}. Listen for what changes in ${barList(score, like.changed)}.`;
  }
  if (span.first === 0)
    return pickup
      ? "Listen once and watch where each hand sits. The tune starts just before the first full bar."
      : "Listen once and watch where each hand sits.";
  return "Listen once and watch where the hands move.";
}

export function handText(
  score: Score,
  bars: readonly Bar[],
  hand: Hand,
  likeness: Likeness | null,
  alone: boolean,
): string {
  const lead = alone
    ? `Only the ${hand} hand plays here.`
    : `${HAND_TITLE[hand]} alone, at your own even pace.`;
  const known = likeness && knownText(score, bars, hand, likeness);
  return `${lead} ${known ?? handFact(score, bars, hand)}`;
}

function knownText(score: Score, bars: readonly Bar[], hand: Hand, like: Likeness) {
  if (!like.changed.length || like.changed.length > bars.length / 3) return null;
  const earlier = barRange(score, like.from, like.from + bars.length - 1);
  return `It is the same as in ${earlier} except in ${barList(score, like.changed)}.`;
}

function handFact(score: Score, bars: readonly Bar[], hand: Hand): string {
  const full = bars.filter((bar) => !bar.pickup && bar.moments[hand].length);
  const odd = oddOneOut(full.map((bar) => bar.print[hand]));
  if (full.length >= 2 && full.every((bar) => bar.print[hand] === full[0].print[hand]))
    return "Every bar is the same, so settle into the pattern.";
  if (odd !== null)
    return `The same bar keeps coming back, so look for the change in ${barName(score, full[odd].index)}.`;

  const moments = momentsOf(bars, hand);
  const pitches = moments.flatMap((group) => group.notes.map((note) => note.midi));
  const barsOf = (groups: typeof moments) => [
    ...new Set(groups.map((group) => group.notes[0].measure)),
  ];
  const jumps = barsOf(leaps(moments, 9));
  if (jumps.length > 2) return "It jumps around, so look ahead to the next key before you move.";
  if (jumps.length)
    return `It has to jump in ${barList(score, jumps)}, so look at the next key before you move.`;

  const wide = barsOf(moments.filter((group) => spanOf(group) >= 12));
  if (wide.length > 2) return "It often stretches an octave or more, so keep the wrist loose.";
  if (wide.length)
    return `It stretches an octave or more in ${barList(score, wide)}, so keep the wrist loose there.`;

  const dotted = full.filter((bar) => hasDottedNote(bar, hand)).map((bar) => bar.index);
  const range = Math.max(...pitches) - Math.min(...pitches);
  const hold = `hold the dotted note in ${dotted.length ? barList(score, dotted) : ""} for its full length`;
  if (range <= 7)
    return dotted.length === 1
      ? `All the notes lie under five fingers. Remember to ${hold}.`
      : "All the notes lie under five fingers, so the hand can stay where it is.";
  if (dotted.length === 1) return `${capital(hold)}.`;
  if (moments.slice(1).every((group, i) => travel(moments[i], group) <= 2))
    return "It moves step by step past five keys, so follow the finger numbers where the hand has to shift.";

  const busiest = clearMaximum(full.map((bar) => bar.moments[hand].length));
  if (busiest !== null)
    return `${capital(barName(score, full[busiest].index))} has the most notes, so take extra care there.`;
  return "Hold each note for its full length.";
}

export function togetherText(score: Score, bars: readonly Bar[], known: KnownHands): string {
  if (known.right !== null && known.left !== null)
    return "You have met each hand's notes before. Now put them together.";
  for (const hand of ["left", "right"] as const) {
    const from = known[hand];
    if (from !== null)
      return `Both hands, slowly and evenly. The ${hand} hand is the same as in ${barRange(score, from, from + bars.length - 1)}.`;
  }
  const right = momentsOf(bars, "right");
  const left = momentsOf(bars, "left");
  const wait = "Both hands, slowly and evenly.";
  for (const hand of ["left", "right"] as const) {
    const [own, other] = hand === "left" ? [left, right] : [right, left];
    if (own.length >= 2 && own.every((group) => coincides(group, other)))
      return own.length === other.length
        ? `${wait} The hands always play at the same moment.`
        : `${wait} Every ${hand} hand note lands with a ${otherHand(hand)} hand note.`;
  }
  const apart = clearMaximum(
    bars.map((bar) => {
      const { right: r, left: l } = bar.moments;
      return Math.min(
        r.filter((group) => !coincides(group, l)).length,
        l.filter((group) => !coincides(group, r)).length,
      );
    }),
  );
  return apart === null
    ? `${wait} ${independence(bars) >= 0.15 ? "They often take turns, so count through the gaps." : "Press notes written above each other at the same moment."}`
    : `${wait} The hands are most independent in ${barName(score, bars[apart].index)}.`;
}

/** Index of the single value that differs from all the others, for three or more. */
function oddOneOut(values: readonly string[]): number | null {
  if (values.length < 3) return null;
  const common = values[0] === values[1] ? values[0] : values[2];
  const odd = values.flatMap((value, i) => (value === common ? [] : [i]));
  return odd.length === 1 ? odd[0] : null;
}

/** Index of a value well above every other, or null when nothing stands out. */
function clearMaximum(values: readonly number[]): number | null {
  const highest = Math.max(...values);
  const index = values.indexOf(highest);
  const rest = values.filter((_, i) => i !== index);
  return rest.length && highest >= 2 && highest >= Math.max(...rest) * 1.5 ? index : null;
}
