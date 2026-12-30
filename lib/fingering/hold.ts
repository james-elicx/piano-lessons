import { isBlack, spanEffort } from "./reach";

/**
 * Where a hand is: the key under each finger (index 1 to 5) in the current position, or `FREE`.
 * A finger stays on its key after playing it, which is what makes a position a position.
 */
export type Hold = readonly number[];
export const FREE = 9999;
export const EMPTY: Hold = [FREE, FREE, FREE, FREE, FREE, FREE];

/** One finger on one key, both outward. */
export interface Press {
  finger: number;
  key: number;
}

export type Move =
  /** The keys lie under the hand. */
  | "stay"
  /** The hand opens or closes around a finger that keeps its place. */
  | "stretch"
  | "thumb-under"
  | "cross-over"
  | "shift";

/** Thumb passes further than this are jumps. */
const LONGEST_PASS = 7;

export function nearestPress(presses: readonly Press[], key: number): Press {
  let best = presses[0];
  for (const press of presses) {
    if (Math.abs(press.key - key) < Math.abs(best.key - key)) best = press;
  }
  return best;
}

/** Two fingers in the right order but closer than they can lie: the hand closes up in passing. */
export function cramped(a: Press, b: Press): boolean {
  const order = Math.sign(b.key - a.key) * Math.sign(b.finger - a.finger);
  return (
    order > 0 &&
    Math.abs(b.key - a.key) < 4 &&
    spanEffort(a.finger, a.key, b.finger, b.key) === Infinity
  );
}

/** How the hand gets from `hold`, having just played `last`, to playing `next`. */
export function moveTo(hold: Hold, last: readonly Press[], next: readonly Press[]): Move {
  let fits = true;
  for (const { finger, key } of next) {
    for (let other = 1; other <= 5 && fits; other++) {
      if (hold[other] === FREE) continue;
      if (other === finger) fits = hold[other] === key;
      else if (spanEffort(finger, key, other, hold[other]) === Infinity) fits = false;
    }
  }
  if (fits) return "stay";

  let anchored = false;
  let blocked = false;
  for (const from of last) {
    const moved = next.some((to) => to.finger === from.finger && to.key !== from.key);
    if (!moved) anchored = true;
    for (const to of next) {
      if (to.finger === from.finger || moved) continue;
      if (spanEffort(from.finger, from.key, to.finger, to.key) === Infinity && !cramped(from, to))
        blocked = true;
    }
  }
  if (anchored && !blocked) return "stretch";

  if (next.length === 1 || last.length === 1) {
    const to = next.length === 1 ? next[0] : nearestPress(next, last[0].key);
    const from = nearestPress(last, to.key);
    const distance = to.key - from.key;
    if (to.finger === 1 && from.finger > 1 && distance > 0 && distance <= LONGEST_PASS)
      return "thumb-under";
    if (from.finger === 1 && to.finger > 1 && distance < 0 && -distance <= LONGEST_PASS)
      return "cross-over";
  }
  return "shift";
}

/** The hold after `move`. `held` are fingers that cannot leave their keys yet. */
export function holdAfter(
  hold: Hold,
  move: Move,
  last: readonly Press[],
  next: readonly Press[],
  held: readonly Press[],
): Hold {
  const after = move === "stay" ? hold.slice() : EMPTY.slice();
  // Once the hand has moved, only the finger it moved around is still known to be in place.
  if (move === "stretch") for (const { finger, key } of last) after[finger] = key;
  for (const { finger, key } of held) after[finger] = key;
  for (const { finger, key } of next) {
    for (let other = 1; other <= 5; other++) {
      if (other === finger || after[other] === FREE) continue;
      if (next.some((press) => press.finger === other)) continue;
      if (spanEffort(finger, key, other, after[other]) === Infinity) after[other] = FREE;
    }
    after[finger] = key;
  }
  return after;
}

/** Weight of putting a finger down on a key it was not already on. */
export function placingEffort({ finger, key }: Press, inChord: boolean): number {
  const black = isBlack(key);
  if (finger === 1) return black ? (inChord ? 0.35 : 0.8) : 0;
  if (finger === 5) return 0.1 + (black ? (inChord ? 0.15 : 0.4) : 0);
  return finger === 4 ? 0.05 : 0;
}
