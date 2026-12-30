import type { Hand, ScoreNote } from "@/lib/score/types";
import { BEAT_EPSILON } from "@/lib/score/time";
import {
  cramped,
  EMPTY,
  FREE,
  holdAfter,
  moveTo,
  nearestPress,
  placingEffort,
  type Hold,
  type Move,
  type Press,
} from "./hold";
import { isBlack, outward, overreach, spanEffort } from "./reach";
import { textbookFingers } from "./textbook";

/** What one hand strikes at one moment. Keys are outward and sorted from the thumb side. */
export interface Moment {
  beat: number;
  /** When the hand is free again: the end of the longest note. */
  end: number;
  keys: { key: number; end: number; notes: ScoreNote[] }[];
}

export function momentsOf(notes: readonly ScoreNote[], hand: Hand): Moment[] {
  const moments: Moment[] = [];
  let chord: Moment | null = null;
  // Grace notes share their beat with the note they decorate but are played before it.
  const ordered = notes
    .filter((note) => note.hand === hand)
    .map((note, i) => ({ note, i }))
    .sort(
      (a, b) =>
        (Math.abs(a.note.onset - b.note.onset) < BEAT_EPSILON
          ? Number(b.note.grace ?? false) - Number(a.note.grace ?? false)
          : a.note.onset - b.note.onset) || a.i - b.i,
    );
  for (const { note } of ordered) {
    const key = outward(hand, note.midi);
    const end = note.grace ? note.onset : note.onset + note.duration;
    if (!chord || note.grace || Math.abs(chord.beat - note.onset) >= BEAT_EPSILON) {
      chord = { beat: note.onset, end, keys: [] };
      moments.push(chord);
    }
    const same = chord.keys.find((entry) => entry.key === key);
    if (same) {
      same.notes.push(note);
      same.end = Math.max(same.end, end);
    } else chord.keys.push({ key, end, notes: [note] });
    chord.end = Math.max(chord.end, end);
    if (note.grace) chord = null;
  }
  for (const moment of moments) moment.keys.sort((a, b) => a.key - b.key);
  return moments;
}

/** A way to play one moment. */
interface Pose {
  presses: Press[];
  effort: number;
}

/** Every rising choice of fingers for `count` keys, by count. */
const CHOICES: number[][][] = [[[]]];
for (let count = 1; count <= 5; count++) {
  CHOICES.push(
    CHOICES[count - 1].flatMap((fingers) =>
      [1, 2, 3, 4, 5]
        .filter((finger) => finger > (fingers.at(-1) ?? 0))
        .map((finger) => [...fingers, finger]),
    ),
  );
}

/** More than five keys: some finger has to take two neighbours. */
function sharedFingers(count: number): number[][] {
  return [Array.from({ length: count }, (_, i) => 1 + Math.round((4 * i) / (count - 1)))];
}

function posesFor(moment: Moment, printed: readonly number[], expected: number): Pose[] {
  const { keys } = moment;
  const every = keys.length <= 5 ? CHOICES[keys.length] : sharedFingers(keys.length);
  let choices = every.filter((fingers) => fingers.every((f, i) => !printed[i] || printed[i] === f));
  if (!choices.length) {
    // The printed fingers cannot be completed in order. Keep them and fit the rest around them.
    choices = every.map((fingers) => fingers.map((finger, i) => printed[i] || finger));
    const distinct = choices.filter((fingers) => new Set(fingers).size === fingers.length);
    if (distinct.length) choices = distinct;
  }
  const inChord = keys.length > 1;
  return choices.map((fingers) => {
    const presses = fingers.map((finger, i) => ({ finger, key: keys[i].key }));
    let effort = expected && fingers[0] !== expected ? 1.5 : 0;
    for (let a = 0; a < presses.length; a++) {
      for (let b = a + 1; b < presses.length; b++) {
        const [low, high] = [presses[a], presses[b]];
        const span = spanEffort(low.finger, low.key, high.finger, high.key);
        effort +=
          span === Infinity
            ? 4 + 1.5 * overreach(low.finger, low.key, high.finger, high.key)
            : span;
      }
      // Black notes in a chord are no reason to avoid the thumb when all of it is black.
      if (inChord && !keys.every(({ key }) => isBlack(key)))
        effort += placingEffort(presses[a], true);
    }
    return { presses, effort };
  });
}

interface State {
  hold: Hold;
  pose: Pose;
  /** Beat until which each finger has to stay down. */
  until: readonly number[];
  cost: number;
  from: State | null;
}

const NEVER: readonly number[] = [0, 0, 0, 0, 0, 0];

/** States kept per moment, and how much worse than the best one may be. */
const WIDTH = 40;
const SLACK = 9;
/** Overlaps shorter than this are legato, not a held note. */
const OVERLAP = 0.06;

/*
 * Efforts share one scale: about 0.1 for a finger that would rather be one key over, 1.5 for a
 * thumb pass after the third finger, 3 for lifting the hand and landing somewhere else. They were
 * settled against the textbook fingerings in tests/fingering-cases.ts.
 */
const centre = (presses: readonly Press[]) =>
  (presses[0].key + presses[presses.length - 1].key) / 2;

/** Passing the thumb under (or over it) from each finger. */
const PASS_EFFORT = [0, 0, 1.7, 1.5, 1.85, 4.5];

/**
 * Chords move as a block: the shape of each chord matters more than which fingers it shares with
 * the one before, unless the hand hardly moves.
 */
function blockEffort(move: Move, last: readonly Press[], next: readonly Press[]): number {
  if (move === "stay" && (last.length === 2 || next.length === 2)) return 0;
  const changed = next.filter((to) =>
    last.some((from) => from.key === to.key && from.finger !== to.finger),
  ).length;
  const distance = Math.abs(centre(next) - centre(last));
  if (distance === 0 && changed === 0) return 0;
  return 0.3 + 0.06 * Math.min(12, distance) + (distance <= 3 ? 0.15 * changed : 0);
}

function moveEffort(
  move: Move,
  hold: Hold,
  last: readonly Press[],
  next: readonly Press[],
): number {
  if (last.length > 1 && next.length > 1) return blockEffort(move, last, next);
  if (move === "stay") return 0;
  if (move === "stretch") {
    // Moving a finger one key along is part of playing. Reaching further opens the hand.
    let effort = last.some((from) => next.some((to) => cramped(from, to))) ? 0.9 : 0.15;
    for (const { finger, key } of next) {
      if (hold.some((at, other) => at === key && other !== finger)) effort += 0.5;
      if (hold[finger] === FREE || hold[finger] === key) continue;
      const justPlayed = next.length === 1 && last.some((press) => press.finger === finger);
      const distance = Math.min(12, Math.abs(key - hold[finger]));
      effort += (justPlayed ? 0.5 : 0) + 0.06 * Math.max(0, distance - 1);
    }
    return effort;
  }
  const to = next.length === 1 ? next[0] : nearestPress(next, last[0].key);
  const from = nearestPress(last, to.key);
  const distance = Math.abs(to.key - from.key);
  if (move === "shift") {
    // The same key again with another finger resets the hand without a jump.
    if (distance === 0 && from.finger !== to.finger) return 1.9;
    return 2.8 + 0.1 * Math.min(12, distance);
  }
  const thumb = to.finger === 1 ? to : from;
  const pivot = to.finger === 1 ? from : to;
  let effort =
    PASS_EFFORT[pivot.finger] + (pivot.finger === 2 ? 0.25 : 0.4) * Math.max(0, distance - 2);
  if (isBlack(thumb.key)) effort += 0.4;
  else if (isBlack(pivot.key)) effort -= 0.2;
  return effort;
}

interface Pace {
  /** Weight of every move: 1 when notes follow on, less with time to spare. */
  haste: number;
  /** The previous note runs right up to this one. */
  joined: boolean;
}

/** Moving is easier with time to do it. Beats, not seconds: learners set their own tempo. */
function paceOf(previous: Moment, next: Moment): Pace {
  const rest = Math.max(0, next.beat - previous.end);
  const wait = next.beat - previous.beat;
  return {
    haste: (1 - 0.75 * Math.min(1, 4 * rest)) * (wait >= 2 ? 0.5 : 1),
    joined: rest < OVERLAP,
  };
}

function advance(state: State, pose: Pose, moment: Moment, { haste, joined }: Pace) {
  const last = state.pose.presses;
  const next = pose.presses;
  const held: Press[] = [];
  let cost = state.cost + pose.effort;
  for (let finger = 1; finger <= 5; finger++) {
    const left = state.until[finger] - moment.beat;
    if (left <= OVERLAP) continue;
    const key = state.hold[finger];
    const canStay = next.every((press) =>
      press.finger === finger
        ? press.key === key
        : spanEffort(press.finger, press.key, finger, key) !== Infinity,
    );
    if (canStay) held.push({ finger, key });
    else cost += 2.5 + Math.min(2, left);
  }

  const move = moveTo(state.hold, last, next);
  cost += haste * moveEffort(move, state.hold, last, next);
  const inChord = next.length > 1;
  // One finger cannot connect two keys.
  if (
    move === "shift" &&
    joined &&
    !inChord &&
    last.some(({ finger }) => finger === next[0].finger)
  )
    cost += 0.6;
  for (const press of next) {
    const settled = state.hold[press.finger] === press.key;
    if (!inChord) cost += placingEffort(press, false) * (settled ? 0.25 : 1);
    if ((move === "stay" || move === "stretch") && !(inChord && last.length > 1)) {
      const near = nearestPress(last, press.key);
      for (let finger = 1; finger <= 5; finger++) {
        const key = state.hold[finger];
        if (finger === press.finger || key === FREE) continue;
        const span = spanEffort(press.finger, press.key, finger, key);
        if (span === Infinity) continue;
        cost += haste * span * (finger === near.finger ? 1 : 0.1);
      }
    }
  }
  return { cost, move, held };
}

/** Finds the easiest fingers for one hand. `printed` returns a finger that must be kept, or 0. */
export function solve(
  moments: readonly Moment[],
  hand: Hand,
  printed: (note: ScoreNote) => number,
): Map<ScoreNote, number> {
  const expected = textbookFingers(
    moments.map(({ beat, keys }) => ({ beat, key: keys.length === 1 ? keys[0].key : null })),
    hand,
  );
  let states: State[] = [];
  moments.forEach((moment, i) => {
    const fixed = moment.keys.map(({ notes }) => notes.map(printed).find(Boolean) ?? 0);
    const poses = posesFor(moment, fixed, expected[i]);
    const pace = i ? paceOf(moments[i - 1], moment) : { haste: 1, joined: false };
    const best = new Map<number, State>();
    let floor = Infinity;
    for (const pose of poses) {
      for (const from of states.length ? states : [null]) {
        let cost = pose.effort;
        let hold: Hold = EMPTY;
        let until: readonly number[] = NEVER;
        if (from) {
          const step = advance(from, pose, moment, pace);
          cost = step.cost;
          if (cost > floor + SLACK) continue;
          hold = holdAfter(from.hold, step.move, from.pose.presses, pose.presses, step.held);
          until = from.until.map((end, finger) =>
            step.held.some((press) => press.finger === finger) ? end : 0,
          );
        } else {
          hold = holdAfter(EMPTY, "shift", [], pose.presses, []);
          if (pose.presses.length === 1) cost += placingEffort(pose.presses[0], false);
        }
        floor = Math.min(floor, cost);
        let id = 0;
        for (let finger = 1; finger <= 5; finger++)
          id = id * 128 + (hold[finger] === FREE ? 0 : Math.abs(hold[finger]));
        for (const { finger } of pose.presses) id += 2 ** (35 + finger);
        const known = best.get(id);
        if (known && known.cost <= cost) continue;
        const ends = until.slice();
        pose.presses.forEach(({ finger }, k) => {
          ends[finger] = Math.max(moment.keys[k].end, ends[finger]);
        });
        best.set(id, { hold, pose, until: ends, cost, from });
      }
    }
    states = [...best.values()]
      .filter((state) => state.cost <= floor + SLACK)
      .sort((a, b) => a.cost - b.cost)
      .slice(0, WIDTH);
  });

  const fingers = new Map<ScoreNote, number>();
  let state: State | null = states[0] ?? null;
  for (let i = moments.length - 1; state; i--, state = state.from) {
    state.pose.presses.forEach(({ finger }, k) => {
      for (const note of moments[i].keys[k].notes) fingers.set(note, finger);
    });
  }
  return fingers;
}
