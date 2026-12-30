import type { Hand } from "@/lib/score/types";
import { HIGHEST, LOWEST } from "./geometry";
import type { LaneNote } from "./lane";
import type { KeyMark, PressedKey } from "./types";

export const KEY_COUNT = HIGHEST - LOWEST + 1;

type Paint = readonly [r: number, g: number, b: number, amount: number];

const RIGHT = [1, 0.55, 0.2] as const;
const LEFT = [0.2, 0.56, 1] as const;
const WRONG = [1, 0.17, 0.33] as const;
const NEUTRAL = [0.72, 0.76, 0.84] as const;
const colourOf = (hand: Hand) => (hand === "right" ? RIGHT : LEFT);

/** Over a key that is not lit: dark, but still clearly a key. */
const UNLIT = [0.015, 0.017, 0.022, 0.72] as const;

const AMOUNT = { now: 0.95, done: 0.55, next: 0.26 };

/**
 * The colour of every key: r, g, b, amount. What the learner does wins over what is asked for, and
 * that wins over what the piece itself is playing.
 */
export function paintKeys(
  into: Float32Array,
  sounding: readonly LaneNote[],
  marks: ReadonlyMap<number, KeyMark>,
  pressed: ReadonlyMap<number, PressedKey>,
  keysOn?: ReadonlySet<number>,
): void {
  into.fill(0);
  const set = (midi: number, [r, g, b, amount]: Paint) => {
    if (midi >= LOWEST && midi <= HIGHEST) into.set([r, g, b, amount], (midi - LOWEST) * 4);
  };
  if (keysOn) for (let key = LOWEST; key <= HIGHEST; key++) if (!keysOn.has(key)) set(key, UNLIT);
  const lit = new Map<number, Hand>();
  for (const note of sounding) {
    if (!note.inRange) continue;
    if (note.practised) lit.set(note.midi, note.hand);
    set(note.midi, [...colourOf(note.hand), note.practised ? 0.7 : 0.3]);
  }
  for (const [midi, mark] of marks) {
    // A key that is still held stays lit even when the same key comes next.
    if (mark.state === "next" && lit.has(midi)) continue;
    set(midi, [...colourOf(mark.hand), AMOUNT[mark.state]]);
  }
  for (const [midi, kind] of pressed) {
    if (kind === "wrong-key") set(midi, [...WRONG, 1]);
    else {
      const hand = marks.get(midi)?.hand ?? lit.get(midi);
      if (kind === "right-key" && hand) {
        // Above 1: the shader brightens the key as well as colouring it.
        const [r, g, b] = colourOf(hand);
        set(midi, [r * 1.25, g * 1.25, b * 1.25, 1]);
      } else if (!hand) set(midi, [...NEUTRAL, 0.55]);
    }
  }
}

const FADE_IN_MS = 30;
const FADE_OUT_MS = 70;

/** Moves the shown colours towards the wanted ones. Returns whether anything is still changing. */
export function fadePaint(shown: Float32Array, wanted: Float32Array, elapsedMs: number): boolean {
  let changing = false;
  for (let i = 0; i < wanted.length; i += 4) {
    const amount = wanted[i + 3];
    if (amount === 0 && shown[i + 3] === 0) continue;
    // A fading key keeps its colour, and a dark key starts in its new colour.
    if (amount > 0 && shown[i + 3] === 0) shown.set(wanted.subarray(i, i + 3), i);
    const k = 1 - Math.exp(-elapsedMs / (amount > shown[i + 3] ? FADE_IN_MS : FADE_OUT_MS));
    let left = 0;
    for (let c = amount > 0 ? 0 : 3; c < 4; c++) {
      const gap = wanted[i + c] - shown[i + c];
      if (Math.abs(gap) < 0.01) shown[i + c] = wanted[i + c];
      else shown[i + c] += gap * k;
      left += Math.abs(wanted[i + c] - shown[i + c]);
    }
    if (left > 0) changing = true;
  }
  return changing;
}
