import type { Hand } from "@/lib/score/types";
import { isBlack } from "./reach";

/**
 * Scales and arpeggios have fingerings every teacher expects, and several choices that are equally
 * comfortable. These tables settle which one. They are a preference, not a rule: held notes and
 * printed fingers win.
 *
 * Each scale is keyed by tonic pitch class and lists the finger for each degree going up.
 */
const WHITE_TONICS = "1231234";
const RIGHT: Record<"major" | "minor", Record<number, string>> = {
  major: {
    ...Object.fromEntries([0, 2, 4, 7, 9, 11].map((tonic) => [tonic, WHITE_TONICS])),
    5: "1234123",
    10: "4123123",
    3: "3123412",
    8: "3412312",
    1: "2312341",
    6: "2341231",
  },
  minor: {
    ...Object.fromEntries([0, 2, 4, 7, 9, 11].map((tonic) => [tonic, WHITE_TONICS])),
    5: "1234123",
    10: "4123123",
    3: "3123412",
    8: "3412312",
    1: "3412312",
    6: "3412312",
  },
};
const LEFT: typeof RIGHT = {
  major: {
    ...Object.fromEntries([0, 2, 4, 5, 7, 9].map((tonic) => [tonic, "1432132"])),
    11: "1321432",
    10: "3214321",
    3: "3214321",
    8: "3214321",
    1: "3214321",
    6: "4321321",
  },
  minor: {
    ...Object.fromEntries([0, 2, 4, 5, 7, 9].map((tonic) => [tonic, "1432132"])),
    11: "1321432",
    10: "2132143",
    3: "2143213",
    8: "3214321",
    1: "3214321",
    6: "4321321",
  },
};
const DEGREES = {
  major: [[0, 2, 4, 5, 7, 9, 11]],
  // Harmonic, natural, melodic.
  minor: [
    [0, 2, 3, 5, 7, 8, 11],
    [0, 2, 3, 5, 7, 8, 10],
    [0, 2, 3, 5, 7, 9, 11],
  ],
};

/** `keys` run from the thumb side outward. Returns the finger for each, 0 for no opinion. */
function scale(keys: readonly number[], hand: Hand): number[] | null {
  const classes = keys.map((key) => Math.abs(key) % 12);
  const ends = [classes[0], classes[classes.length - 1]];
  let best: { fingers: number[]; rank: number } | null = null;
  for (const mode of ["major", "minor"] as const) {
    for (const steps of DEGREES[mode]) {
      for (let tonic = 0; tonic < 12; tonic++) {
        const degrees = classes.map((pitch) => steps.indexOf((pitch - tonic + 12) % 12));
        if (degrees.includes(-1)) continue;
        const rank = ends.filter((end) => end === tonic).length;
        const table = (hand === "right" ? RIGHT : LEFT)[mode][tonic];
        // Without black keys to steer the thumb, a run that is not from tonic to tonic is freer.
        if (rank === 0 && (table === WHITE_TONICS || table === "1432132")) continue;
        if (best && best.rank >= rank) continue;
        best = { rank, fingers: degrees.map((degree) => Number(table[degree])) };
      }
    }
  }
  if (!best) return null;
  const { fingers } = best;
  const last = fingers.length - 1;
  // No thumb follows at the far end, so the hand simply continues to the next finger.
  if (fingers[last] === 1) fingers[last] = fingers[last - 1] + 1;
  if (fingers[0] === 4) fingers[0] = 2;
  return fingers;
}

function chromatic(keys: readonly number[]): number[] {
  // Third finger on black keys, second on the outer key of a white pair (E-F and B-C).
  return keys.map((key, i) => (isBlack(key) ? 3 : i > 0 && !isBlack(keys[i - 1]) ? 2 : 1));
}

/** Broken triads running over an octave or more. */
function arpeggio(keys: readonly number[], hand: Hand): number[] | null {
  const last = keys.length - 1;
  const gaps = keys.slice(1).map((key, i) => key - keys[i]);
  if (last < 3 || gaps.some((gap, i) => gap !== gaps[i % 3]) || keys[3] - keys[0] !== 12)
    return null;
  // The thumb takes the inner key, or the first white key after a black one.
  const firstWhite = keys.findIndex((key) => !isBlack(key));
  const thumb = Math.max(0, firstWhite);
  const outer = keys.slice(0, 3).find((_, i) => (i - thumb + 3) % 3 === 2)!;
  const before = gaps[(thumb + 1) % 3];
  const after = gaps[(thumb + 2) % 3];
  // Third or fourth finger: whichever leaves the easier stretch on either side.
  const fourth =
    before === 5 || (hand === "left" && (after === 3 || (after === 4 && !isBlack(outer))));
  const fingers = keys.map((_, i) => [1, 2, fourth ? 4 : 3][(i - thumb + 3) % 3]);
  if (fingers[last] === 1) fingers[last] = 5;
  if (fingers[0] > 2) fingers[0] = 2;
  return fingers;
}

function patternFor(keys: readonly number[], hand: Hand): number[] | null {
  const gaps = keys.slice(1).map((key, i) => key - keys[i]);
  if (gaps.every((gap) => gap === 1)) return keys.length >= 5 ? chromatic(keys) : null;
  if (gaps.every((gap) => gap <= 3)) return keys.length >= 7 ? scale(keys, hand) : null;
  return gaps.every((gap) => gap >= 3 && gap <= 5) ? arpeggio(keys, hand) : null;
}

/** Notes further apart than this do not feel like one run. */
const LONGEST_STEP = 1.01;

/**
 * The expected finger for each moment of a hand, 0 where there is no convention. `line` has the
 * outward key of single notes and null for chords.
 */
export function textbookFingers(
  line: readonly { beat: number; key: number | null }[],
  hand: Hand,
): number[] {
  const fingers = line.map(() => 0);
  const step = (i: number) => {
    const [a, b] = [line[i], line[i + 1]];
    if (!b || a.key === null || b.key === null || b.beat - a.beat > LONGEST_STEP) return 0;
    return Math.abs(b.key - a.key) > 5 ? 0 : Math.sign(b.key - a.key);
  };
  for (let first = 0; first < line.length - 1;) {
    const direction = step(first);
    let last = first + 1;
    if (direction) {
      while (step(last) === direction) last++;
      const keys = line.slice(first, last + 1).map(({ key }) => key!);
      if (direction < 0) keys.reverse();
      patternFor(keys, hand)?.forEach((finger, i) => {
        fingers[direction < 0 ? last - i : first + i] = finger;
      });
    }
    first = last;
  }
  return fingers;
}
