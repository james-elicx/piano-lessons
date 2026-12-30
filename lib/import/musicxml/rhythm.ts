import { allOf, childrenOf, find, numberOf, textOf } from "./dom";

/** Note lengths in quarters, as a power of two. */
const TYPE_POWER: Record<string, number> = {
  maxima: 5,
  long: 4,
  breve: 3,
  whole: 2,
  half: 1,
  quarter: 0,
  eighth: -1,
  "16th": -2,
  "32nd": -3,
  "64th": -4,
  "128th": -5,
  "256th": -6,
};

export interface WrittenLength {
  /** Exact length in quarters as a fraction. */
  top: number;
  bottom: number;
  tuplet: boolean;
}

/** The length the notehead, dots and tuplet show, or null when the note has no <type>. */
export function writtenLength(note: Element): WrittenLength | null {
  const power = TYPE_POWER[textOf(note, "type")];
  if (power === undefined) return null;
  const dots = Math.min(4, childrenOf(note, "dot").length);
  const modification = find(note, "time-modification");
  const actual = (modification && numberOf(modification, "actual-notes")) || 1;
  const normal = (modification && numberOf(modification, "normal-notes")) || 1;
  return {
    top: 2 ** Math.max(0, power) * (2 ** (dots + 1) - 1) * normal,
    bottom: 2 ** Math.max(0, -power) * 2 ** dots * actual,
    tuplet: actual !== normal,
  };
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Keeps every position in a long piece an exact integer in a double. */
const FINEST = 1e10;

/**
 * Ticks per quarter in which every division and every tuplet of the piece is a whole number, so
 * positions add up without drifting.
 */
export function commonTicks(parts: Element[]): number {
  let ticks = 64;
  const include = (value: number) => {
    if (!Number.isInteger(value) || value < 1) return;
    const next = (ticks / gcd(ticks, value)) * value;
    if (next <= FINEST) ticks = next;
  };
  for (const part of parts) {
    for (const el of new Set(allOf(part, "divisions").map((div) => Number(div.textContent))))
      include(el);
    const bottoms = new Set<number>();
    for (const el of allOf(part, "time-modification")) {
      const length = el.parentElement && writtenLength(el.parentElement);
      if (length) bottoms.add(length.bottom);
    }
    bottoms.forEach(include);
  }
  return ticks;
}
