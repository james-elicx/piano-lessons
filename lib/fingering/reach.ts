import type { Finger, Hand } from "@/lib/score/types";

/**
 * Everything here works on "outward" keys: semitones counted from the thumb side of the hand
 * towards the little finger. The left hand is then the same as the right hand in a mirror.
 */
export const outward = (hand: Hand, midi: number) => (hand === "right" ? midi : -midi);

/** Position across the keyboard in white keys. Black keys sit on the halves. */
const WHITE = [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6];
const place = (key: number) => {
  const midi = Math.abs(key);
  const across = Math.floor(midi / 12) * 7 + WHITE[midi % 12];
  return key < 0 ? -across : across;
};
export const isBlack = (key: number) => WHITE[Math.abs(key) % 12] % 1 !== 0;

/**
 * Semitones between two fingers of an average adult hand, after Parncutt et al. (1997):
 * tightest reach, relaxed from, relaxed to, comfortable to, furthest reach.
 */
type Reach = readonly [min: number, from: number, to: number, comfortable: number, max: number];
const REACH: Record<string, Reach> = {
  "12": [1, 1, 5, 8, 10],
  "13": [1, 3, 7, 10, 12],
  "14": [3, 5, 9, 12, 14],
  "15": [4, 7, 12, 14, 16],
  "23": [1, 1, 2, 4, 5],
  "24": [2, 3, 4, 6, 7],
  "25": [3, 5, 7, 8, 10],
  "34": [1, 1, 2, 3, 4],
  "35": [2, 3, 4, 6, 7],
  "45": [1, 1, 2, 4, 5],
};
const PAIRS: (Reach | null)[][] = Array.from({ length: 6 }, (_, a) =>
  Array.from({ length: 6 }, (_, b) => REACH[`${a}${b}`] ?? null),
);

/** Effort of having two fingers on two keys, or Infinity when a hand cannot. */
export function spanEffort(fingerA: number, keyA: number, fingerB: number, keyB: number): number {
  if (fingerA > fingerB) return spanEffort(fingerB, keyB, fingerA, keyA);
  const reach = PAIRS[fingerA][fingerB];
  const distance = keyB - keyA;
  if (!reach || distance < reach[0] || distance > reach[4]) return Infinity;
  // Fingers like to sit on neighbouring white keys, whatever the semitones say.
  let effort = 0.1 * Math.abs(place(keyB) - place(keyA) - (fingerB - fingerA));
  if (fingerA === 4 && distance > reach[2]) effort += 0.2;
  if (distance < reach[1]) effort += 0.35 * (reach[1] - distance);
  if (distance > reach[2]) effort += 0.25 * (distance - reach[2]);
  if (distance > reach[3]) effort += 0.7 * (distance - reach[3]);
  return effort;
}

/** How far apart two fingers would have to be beyond (or inside) what a hand can do. */
export function overreach(fingerA: number, keyA: number, fingerB: number, keyB: number): number {
  if (fingerA > fingerB) return overreach(fingerB, keyB, fingerA, keyA);
  const reach = PAIRS[fingerA][fingerB];
  const distance = keyB - keyA;
  return reach ? Math.max(0, reach[0] - distance, distance - reach[4]) : 0;
}

/** The key where a finger would rest if `from` stays on `key` and the hand is relaxed. */
export function restingKey(from: Finger, key: number, finger: Finger): number {
  const target = place(key) + (finger - from);
  const direction = Math.sign(finger - from);
  let at = key;
  while (direction * (target - place(at)) > 0.5) at += direction;
  return isBlack(at) && at !== key ? at + direction : at;
}
