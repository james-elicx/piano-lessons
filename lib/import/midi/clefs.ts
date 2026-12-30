import type { Clef } from "./write.ts";

/** Lowest and highest note that are easy to read, a few ledger lines included. */
const COMFORT: Record<Clef, [number, number]> = { treble: [55, 84], bass: [36, 64] };
/** Ledger-line trouble worth putting up with before changing clef. */
const CHANGE = 30;

/**
 * Chooses a clef for every bar of one staff. `bars` holds the pitches of each bar. A clef changes
 * only when it clears up a run of ledger lines, never for a stray note.
 */
export function chooseClefs(bars: number[][], usual: Clef): Clef[] {
  const clefs: Clef[] = [usual, usual === "treble" ? "bass" : "treble"];
  const trouble = (pitches: number[], clef: Clef) => {
    const [low, high] = COMFORT[clef];
    const total = pitches.reduce((sum, p) => sum + Math.max(0, low - p, p - high), 0);
    return pitches.length ? (total / pitches.length) * Math.min(4, pitches.length) : 0;
  };
  let costs = [0, 6];
  const history: number[][] = [];
  for (const pitches of bars) {
    const from = costs.map((cost, i) => (costs[1 - i] + CHANGE < cost ? 1 - i : i));
    costs = clefs.map(
      (clef, i) => costs[from[i]] + (from[i] === i ? 0 : CHANGE) + trouble(pitches, clef),
    );
    history.push(from);
  }
  const result: Clef[] = [];
  let at = costs[1] < costs[0] ? 1 : 0;
  for (let b = bars.length - 1; b >= 0; b--) {
    result.unshift(clefs[at]);
    at = history[b][at];
  }
  return result;
}
