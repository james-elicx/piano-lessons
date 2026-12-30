import type { StaffNote } from "./notes";
import { canAppear, hasMet, inPlay, need, type Reading } from "./progress";
import type { Tune } from "./tunes";

/** A tune and the piece it is from. */
export interface PieceTune extends Tune {
  piece: string;
}

export type Round =
  | { kind: "notes"; notes: StaffNote[] }
  | { kind: "tune"; notes: StaffNote[]; tune: PieceTune };

export interface PlanInput {
  reading: Reading;
  tunes: readonly PieceTune[];
  /** Tunes read since the page was opened, by `tuneKey`, oldest first. */
  played: readonly string[];
  /** What the round before this one was. */
  before: Round["kind"] | null;
  now: number;
  /** 0 to 1, as Math.random. */
  random: () => number;
}

/** About a minute for a beginner. */
export const ROUND_NOTES = 20;
/** A tune is for reading, so nearly everything in it has to be familiar. */
const NEW_IN_A_TUNE = 2;
/** A familiar note between new ones, and still enough tries left for the last of them. */
const NEW_EVERY = 2;

export const tuneKey = ({ piece, id }: PieceTune) => `${piece} ${id}`;

export function planRound(input: PlanInput): Round {
  const { reading, before } = input;
  const unmet = inPlay(reading).filter((note) => !hasMet(reading, note)).length;
  const turn =
    reading.source === "pieces" ||
    (reading.source === "mix" && before !== "tune" && unmet <= NEW_IN_A_TUNE);
  const tune = turn ? pickTune(input) : null;
  return tune ? { kind: "tune", notes: tune.notes, tune } : { kind: "notes", notes: mixed(input) };
}

export const readable = (reading: Reading, tune: Tune) =>
  tune.notes.every((note) => canAppear(reading, note)) &&
  new Set(tune.notes.filter((note) => !hasMet(reading, note)).map(({ id }) => id)).size <=
    NEW_IN_A_TUNE;

/** The tune that practises most of what needs it, out of those that can be read already. */
function pickTune({ reading, tunes, played, now, random }: PlanInput): PieceTune | null {
  const open = tunes.filter((tune) => readable(reading, tune));
  const fresh = open.filter((tune) => !played.includes(tuneKey(tune)));
  // Out of new ones: only when the learner asked for tunes, and never the same twice running.
  const choice =
    fresh.length || reading.source !== "pieces"
      ? fresh
      : open.filter((tune) => tuneKey(tune) !== played.at(-1));
  let best: PieceTune | null = null;
  let most = -Infinity;
  for (const tune of choice) {
    const total = tune.notes.reduce((sum, note) => sum + need(reading, note, now), 0);
    const worth =
      total / tune.notes.length +
      (tune.opening ? 0.8 : 0) +
      (tune.phrase ? 0.6 : 0) +
      random() * 0.6;
    if (worth > most) [best, most] = [tune, worth];
  }
  return best;
}

/** Random notes, more often the ones that need it. New ones come one by one, in their own order. */
function mixed({ reading, now, random }: PlanInput): StaffNote[] {
  const pool = inPlay(reading).filter((note) => hasMet(reading, note));
  const unmet = inPlay(reading).filter((note) => !hasMet(reading, note));
  const times = new Map<string, number>();
  const notes: StaffNote[] = [];
  while (notes.length < ROUND_NOTES) {
    const previous = notes.at(-1)?.id;
    const options = pool.filter(({ id }) => id !== previous);
    let next: StaffNote;
    if (unmet.length && (!options.length || notes.length % NEW_EVERY === 0)) {
      next = unmet.shift()!;
      pool.push(next);
    } else {
      const weights = options.map(
        (note) => need(reading, note, now) / (1 + (times.get(note.id) ?? 0)) ** 3,
      );
      let at = random() * weights.reduce((sum, weight) => sum + weight, 0);
      const index = weights.findIndex((weight) => (at -= weight) <= 0);
      next = options[index < 0 ? options.length - 1 : index];
    }
    times.set(next.id, (times.get(next.id) ?? 0) + 1);
    notes.push(next);
  }
  return notes;
}
