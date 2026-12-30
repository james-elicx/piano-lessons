import { LEFT, median, RIGHT, type HandIndex, type PlayedNote } from "./units.ts";

/** Fingers of one chord land this close together, in seconds. */
const CHORD_GAP = 0.035;
const CHORD_WIDTH = 0.06;
/** A rolled chord is slower, but then its notes ring on together. */
const ROLL_GAP = 0.09;
const ROLL_RING = 0.4;

/** Groups notes that were meant to sound together. `notes` must be sorted by onset. */
export function chordsOf<T extends PlayedNote>(notes: readonly T[]): T[][] {
  const chords: T[][] = [];
  let last: T | undefined;
  for (const note of notes) {
    const chord = chords.at(-1);
    const gap = last ? note.onsetSeconds - last.onsetSeconds : Infinity;
    const together =
      chord && gap <= CHORD_GAP && note.onsetSeconds - chord[0].onsetSeconds <= CHORD_WIDTH;
    const rolled =
      chord &&
      gap <= ROLL_GAP &&
      Math.min(last!.endSeconds, note.endSeconds) - note.onsetSeconds > ROLL_RING &&
      chord.every((other) => other.midi !== note.midi);
    if (together || rolled) chord.push(note);
    else chords.push([note]);
    last = note;
  }
  return chords;
}

const RIGHT_NAME = /\b(right|r\.?h\.?|rechts|rechte|droite|destra|treble|upper)\b/i;
const LEFT_NAME = /\b(left|l\.?h\.?|links|linke|gauche|sinistra|bass|lower)\b/i;

export interface HandSplit {
  /** Parallel to the notes given. */
  hands: HandIndex[];
  guessed: boolean;
}

/** `notes` must be sorted by onset. `nameOf` gives the track name of a stream. */
export function splitHands(notes: PlayedNote[], nameOf: (stream: string) => string): HandSplit {
  const streams = [...new Set(notes.map((note) => note.stream))];
  const byStream = fromNames(streams, nameOf) ?? fromRegister(notes, streams);
  if (byStream) return { hands: notes.map((note) => byStream.get(note.stream)!), guessed: false };
  return { hands: splitByReach(notes), guessed: true };
}

function fromNames(streams: string[], nameOf: (stream: string) => string) {
  const hands = new Map<string, HandIndex>();
  for (const stream of streams) {
    const name = nameOf(stream);
    const right = RIGHT_NAME.test(name);
    if (right === LEFT_NAME.test(name)) return null;
    hands.set(stream, right ? RIGHT : LEFT);
  }
  return new Set(hands.values()).size === 2 ? hands : null;
}

function fromRegister(notes: PlayedNote[], streams: string[]) {
  if (streams.length !== 2) return null;
  const [first, second] = streams.map((stream) => notes.filter((note) => note.stream === stream));
  const difference = median(first.map((n) => n.midi)) - median(second.map((n) => n.midi));
  if (Math.abs(difference) < 5) return null;
  const upper = difference > 0 ? streams[0] : streams[1];
  let together = 0;
  let crossed = 0;
  for (const group of chordsOf(notes)) {
    const high = group.filter((note) => note.stream === upper).map((note) => note.midi);
    const low = group.filter((note) => note.stream !== upper).map((note) => note.midi);
    if (!high.length || !low.length) continue;
    together++;
    if (Math.min(...high) < Math.max(...low)) crossed++;
  }
  if (crossed > together * 0.2) return null;
  return new Map<string, HandIndex>(streams.map((s) => [s, s === upper ? RIGHT : LEFT]));
}

interface HandState {
  centre: number;
  low: number;
  high: number;
  time: number;
  held: PlayedNote[];
  /** What the hand played within the last moments, which it can reach again without moving. */
  recent: { low: number; high: number; time: number }[];
}

interface Path {
  cost: number;
  hands: [HandState, HandState];
  /** How many of the group's notes, from the bottom, the left hand takes. */
  split: number;
  previous: Path | null;
}

const BEAM_WIDTH = 24;
/** Seconds a hand is taken to stay where it was. */
const POSITION_MEMORY = 0.9;

/**
 * Walks through the piece choosing a split point for every moment, keeping the cheapest few ways of
 * getting there. Cheap means small spans, short jumps, no crossed hands and no line passed to and fro.
 */
function splitByReach(notes: PlayedNote[]): HandIndex[] {
  const indexed = notes.map((note, index) => ({ ...note, index }));
  const groups = chordsOf(indexed).map((group) => group.sort((a, b) => a.midi - b.midi));
  const resting = (centre: number): HandState => ({
    centre,
    low: centre,
    high: centre,
    time: -10,
    held: [],
    recent: [],
  });
  let paths: Path[] = [{ cost: 0, hands: [resting(70), resting(50)], split: 0, previous: null }];

  for (const played of groups) {
    const time = Math.min(...played.map((note) => note.onsetSeconds));
    const next = new Map<string, Path>();
    for (const path of paths)
      for (let split = 0; split <= played.length; split++) {
        const lower = played.slice(0, split);
        const upper = played.slice(split);
        const cost =
          path.cost +
          reachCost(path.hands[RIGHT], upper, time) +
          reachCost(path.hands[LEFT], lower, time) +
          crossingCost(path.hands, upper, lower, time);
        const hands: Path["hands"] = [
          moved(path.hands[RIGHT], upper, time),
          moved(path.hands[LEFT], lower, time),
        ];
        const key = `${hands[0].centre}|${hands[1].centre}|${split}`;
        const known = next.get(key);
        if (!known || cost < known.cost) next.set(key, { cost, hands, split, previous: path });
      }
    paths = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, BEAM_WIDTH);
  }

  const result = notes.map((): HandIndex => RIGHT);
  let path: Path | null = paths[0];
  for (let g = groups.length - 1; g >= 0 && path; g--, path = path.previous)
    for (let i = 0; i < path.split; i++) result[groups[g][i].index] = LEFT;
  return result;
}

const stillHeld = (state: HandState, time: number) =>
  state.held.filter((note) => note.endSeconds > time + 0.04);

function moved(state: HandState, notes: PlayedNote[], time: number): HandState {
  if (!notes.length) return state;
  const low = notes[0].midi;
  const high = notes[notes.length - 1].midi;
  const held = [...stillHeld(state, time), ...notes].slice(-5);
  const recent = [
    ...state.recent.filter((r) => time - r.time < POSITION_MEMORY),
    { low, high, time },
  ];
  return { centre: (low + high) / 2, low, high, time, held, recent };
}

function reachCost(state: HandState, notes: PlayedNote[], time: number): number {
  if (!notes.length) return 0;
  const low = notes[0].midi;
  const high = notes[notes.length - 1].midi;
  let cost = Math.max(0, high - low - 12) * 1.5 + (high - low > 16 ? 15 : 0);
  cost += Math.max(0, notes.length - 5) * 10;
  // Two hands share a wide chord when they can.
  cost += Math.max(0, high - low - 5) * 0.08;

  // Held notes tie the hand down, but some files bake the pedal into note lengths, so cap this.
  const held = stillHeld(state, time).map((note) => note.midi);
  const span = Math.max(high, ...held) - Math.min(low, ...held);
  cost += Math.min(5, Math.max(0, span - 12) * 0.6);

  // Within an octave of what it just played a hand hardly moves. Further out it has to jump.
  const recent = state.recent.filter((r) => time - r.time < POSITION_MEMORY);
  const reach =
    Math.max(high, ...recent.map((r) => r.high)) - Math.min(low, ...recent.map((r) => r.low));
  const distance = Math.abs((low + high) / 2 - state.centre);
  const hurry = Math.min(1, 0.6 / (time - state.time + 0.1));
  return cost + (distance * 0.04 + Math.max(0, reach - 12) * 0.14) * hurry;
}

function crossingCost(
  hands: Path["hands"],
  upper: PlayedNote[],
  lower: PlayedNote[],
  time: number,
) {
  let cost = 0;
  for (const note of upper) cost += Math.max(0, 56 - note.midi) * 0.05;
  for (const note of lower) cost += Math.max(0, note.midi - 64) * 0.05;
  const recent = (state: HandState) => time - state.time < 1 || stillHeld(state, time).length > 0;
  const [right, left] = hands;
  if (upper.length && recent(left) && upper[0].midi <= left.high)
    cost += 1.5 + (left.high - upper[0].midi) * 0.15;
  if (lower.length && recent(right) && lower[lower.length - 1].midi >= right.low)
    cost += 1.5 + (lower[lower.length - 1].midi - right.low) * 0.15;
  // Passing a line between the hands takes a reason, and more so when it moves by small steps.
  const handOver = (notes: PlayedNote[], own: HandState, other: HandState) => {
    if (!notes.length || other.time <= own.time || time - other.time > 0.8) return 0;
    const step = Math.abs((notes[0].midi + notes[notes.length - 1].midi) / 2 - other.centre);
    return step <= 4 ? 1.4 : 0.7;
  };
  if (!lower.length) cost += handOver(upper, right, left);
  if (!upper.length) cost += handOver(lower, left, right);
  return cost;
}
