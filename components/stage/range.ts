import { BEAT_EPSILON, inHand } from "@/lib/score/time";
import type { HandSelection, Score } from "@/lib/score/types";
import { HIGHEST, isBlack, LOWEST } from "./geometry";

/** Two and a half octaves, in white keys. */
const FEWEST_WHITE_KEYS = 18;

const whiteBelow = (midi: number) => {
  let key = midi - 1;
  while (key > LOWEST && isBlack(key)) key--;
  return Math.max(LOWEST, key);
};
const whiteAbove = (midi: number) => {
  let key = midi + 1;
  while (key < HIGHEST && isBlack(key)) key++;
  return Math.min(HIGHEST, key);
};

/**
 * The keys to frame for a practised range: every note in it with a spare white key on each side,
 * then widened evenly to at least two and a half octaves. It depends only on the lowest and highest
 * note, so moving between similar bars keeps the picture still.
 */
export function rangeFor(
  score: Score,
  startBeat: number,
  endBeat: number,
  hands: HandSelection,
): [low: number, high: number] {
  let low = Infinity;
  let high = -Infinity;
  for (const note of score.notes) {
    if (!inHand(note.hand, hands)) continue;
    if (note.onset < startBeat - BEAT_EPSILON || note.onset >= endBeat - BEAT_EPSILON) continue;
    low = Math.min(low, note.midi);
    high = Math.max(high, note.midi);
  }
  if (low > high) [low, high] = [60, 60];
  low = whiteBelow(low);
  high = whiteAbove(high);

  let count = 0;
  for (let key = low; key <= high; key++) if (!isBlack(key)) count++;
  while (count < FEWEST_WHITE_KEYS) {
    const addBelow = high >= HIGHEST || (count % 2 === 0 && low > LOWEST);
    if (addBelow) low = whiteBelow(low);
    else high = whiteAbove(high);
    count++;
  }
  return [low, high];
}
