import type { Finger, Hand, Score, ScoreNote } from "@/lib/score/types";
import { BEAT_EPSILON } from "@/lib/score/time";
import { EMPTY, FREE, holdAfter, moveTo, type Hold, type Move, type Press } from "./hold";
import { restingKey, spanEffort } from "./reach";
import { momentsOf } from "./solve";

export interface HandPosition {
  hand: Hand;
  startBeat: number;
  /** Where the next position of this hand starts, or the end of the last note. */
  endBeat: number;
  /** Lowest and highest key the hand covers in this position. */
  low: number;
  high: number;
  /** Which key each finger rests on or plays, where known. */
  keys: Partial<Record<Finger, number>>;
  /** The keys as the score spells them. */
  names: Partial<Record<Finger, string>>;
  /** The finger to place first: the thumb where possible, or the one that makes the move. */
  guide: Finger;
  /** Change from the previous position of this hand: null for the first. Semitones up are positive. */
  move: {
    kind: "shift" | "thumb-under" | "cross-over" | "stretch";
    semitones: number;
  } | null;
}

/** A finger may slip this far, for example from F to F sharp, without the hand going anywhere. */
const SLIP = 2;
/** Reaching for a key harder than this (see `spanEffort`) takes the hand with it. */
const EASY_REACH = 1.5;

interface Draft {
  startBeat: number;
  move: Move;
  lead: Finger;
  /** First key of each finger, outward. Later slips are measured from here. */
  home: number[];
  /** The score's names for those keys, by finger. */
  names: string[];
  /** Every key played, slips included. */
  played: number[];
}

/** Where each hand sits through the piece. Needs a score that `assignFingering` has completed. */
export function handPositions(score: Score): HandPosition[] {
  return (["left", "right"] as const)
    .flatMap((hand) => positionsOf(score.notes, hand))
    .sort((a, b) => a.startBeat - b.startBeat);
}

function positionsOf(notes: readonly ScoreNote[], hand: Hand): HandPosition[] {
  const drafts: Draft[] = [];
  let hold: Hold = EMPTY;
  let last: Press[] = [];
  let end = 0;
  for (const moment of momentsOf(notes, hand)) {
    const next = moment.keys.map(({ key, notes: [note] }) => ({ finger: note.finger ?? 1, key }));
    const move = moveTo(hold, last, next);
    let draft = drafts.at(-1);
    const fits = (move === "stay" || move === "stretch") && draft && underHand(draft, next);
    if (!draft || !fits) {
      draft = {
        startBeat: moment.beat,
        move,
        lead: next[0].finger as Finger,
        home: EMPTY.slice(),
        names: [],
        played: [],
      };
      drafts.push(draft);
    }
    next.forEach(({ finger, key }, i) => {
      draft.played.push(key);
      if (draft.home[finger] !== FREE) return;
      draft.home[finger] = key;
      draft.names[finger] = moment.keys[i].notes[0].name;
    });
    hold = holdAfter(hold, move, last, next, []);
    last = next;
    end = Math.max(end, moment.end);
  }

  const positions = drafts.map((draft, i) => finish(draft, hand, drafts[i + 1]?.startBeat ?? end));
  for (let i = 1; i < positions.length; i++) {
    const [from, to] = [positions[i - 1], positions[i]];
    to.move = travel(from, to, drafts[i].move);
    to.guide = guideFor(from, to, drafts[i].lead);
  }
  return positions;
}

/** Whether the hand can take `next` from the position it is in, at most slipping a finger. */
function underHand(draft: Draft, next: readonly Press[]): boolean {
  return next.every(({ finger, key }) => {
    if (draft.home[finger] !== FREE) return Math.abs(draft.home[finger] - key) <= SLIP;
    return draft.home.every(
      (at, other) => at === FREE || spanEffort(finger, key, other, at) <= EASY_REACH,
    );
  });
}

function finish(draft: Draft, hand: Hand, endBeat: number): HandPosition {
  const rests: Press[] = [];
  draft.home.forEach((key, finger) => {
    // Printed fingers can contradict each other. Show only fingers in a possible order.
    if (key !== FREE && rests.every((inner) => inner.key < key)) rests.push({ finger, key });
  });
  const keys = Object.fromEntries(rests.map(({ finger, key }) => [finger, Math.abs(key)]));
  const names = Object.fromEntries(rests.map(({ finger }) => [finger, draft.names[finger]]));
  const inner = rests[0];
  const outer = rests[rests.length - 1];
  const covered = [
    ...draft.played,
    restingKey(inner.finger as Finger, inner.key, 1),
    restingKey(outer.finger as Finger, outer.key, 5),
  ];
  const midi = covered.map((key) => Math.min(108, Math.max(21, Math.abs(key))));
  return {
    hand,
    startBeat: draft.startBeat,
    endBeat,
    low: Math.min(...midi),
    high: Math.max(...midi),
    keys,
    names,
    guide: names[1] || !names[draft.lead] ? (inner.finger as Finger) : draft.lead,
    move: null,
  };
}

/** Names the move by where the edges of the hand go. Semitones are measured at the thumb side. */
function travel(from: HandPosition, to: HandPosition, move: Move): HandPosition["move"] {
  const low = to.low - from.low;
  const high = to.high - from.high;
  const thumbSide = to.hand === "right" ? low : high;
  if (move === "thumb-under" || move === "cross-over") return { kind: move, semitones: thumbSide };
  // One edge stays put: the hand opens or closes. Otherwise all of it has moved.
  if (Math.min(Math.abs(low), Math.abs(high)) <= 1 && low !== high)
    return { kind: "stretch", semitones: Math.abs(low) > Math.abs(high) ? low : high };
  return { kind: "shift", semitones: thumbSide };
}

/** Which finger a learner should think about for the move. `lead` plays first. */
function guideFor(from: HandPosition, to: HandPosition, lead: Finger): Finger {
  if (to.move?.kind === "cross-over" && to.names[lead]) return lead;
  if (to.move?.kind === "stretch") {
    // The finger at the edge that moved.
    const moved = to.move.semitones === to.high - from.high ? "high" : "low";
    const fingers = Object.keys(to.keys).map(Number) as Finger[];
    const outer = (moved === "high") === (to.hand === "right");
    return outer ? fingers[fingers.length - 1] : fingers[0];
  }
  return to.guide;
}

const indexes = new WeakMap<readonly HandPosition[], Record<Hand, HandPosition[]>>();

function ofHand(positions: readonly HandPosition[], hand: Hand): HandPosition[] {
  let index = indexes.get(positions);
  if (!index) {
    index = {
      left: positions.filter((position) => position.hand === "left"),
      right: positions.filter((position) => position.hand === "right"),
    };
    indexes.set(positions, index);
  }
  return index[hand];
}

/** Index of the last position that has started by `beat`, or -1. */
function lastStarted(list: readonly HandPosition[], beat: number): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (list[middle].startBeat <= beat + BEAT_EPSILON) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/**
 * The position of a hand at `beat`. It lasts through rests until the hand has to move, and is null
 * before the hand first plays and after it has finished.
 */
export function positionAt(
  positions: readonly HandPosition[],
  hand: Hand,
  beat: number,
): HandPosition | null {
  const list = ofHand(positions, hand);
  const found = list[lastStarted(list, beat)];
  return found && beat < found.endBeat - BEAT_EPSILON ? found : null;
}

/** The next position this hand has to reach after `beat`, or null when it can stay to the end. */
export function nextMove(
  positions: readonly HandPosition[],
  hand: Hand,
  beat: number,
): HandPosition | null {
  const list = ofHand(positions, hand);
  return list[lastStarted(list, beat) + 1] ?? null;
}

/** A short instruction: "Right thumb on C4", "Move up: thumb to G4", "Thumb under to F4". */
export function describePosition(position: HandPosition): string {
  const { move, names, hand, guide } = position;
  const finger = guide === 1 ? "thumb" : `finger ${guide}`;
  const key = names[guide];
  if (!move) return `${hand === "right" ? "Right" : "Left"} ${finger} on ${key}`;
  if (move.kind === "thumb-under") return `Thumb under to ${key}`;
  if (move.kind === "cross-over") return `Cross over: ${finger} to ${key}`;
  if (move.kind === "stretch") return `Reach: ${finger} to ${key}`;
  if (move.semitones === 0) return `Change to ${finger} on ${key}`;
  return `${move.semitones > 0 ? "Move up" : "Move down"}: ${finger} to ${key}`;
}
