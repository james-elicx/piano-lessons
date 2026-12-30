import { FIRST_NOTES, LEARNING_ORDER, natural, staffNote, type StaffNote } from "./notes";

/** Where the notes of a round come from: pieces under way and favourites, random notes, or both. */
export type RoundSource = "mix" | "pieces" | "random";

export interface Skill {
  /** The latest tries, oldest first: ms until the right key, or null when it took a second try or help. */
  recent: (number | null)[];
  /** Date.now() of the latest. */
  at: number;
}

export interface Reading {
  /** How many notes of `LEARNING_ORDER` are in play. */
  introduced: number;
  /** By `StaffNote.id`. A note that is in here has been shown at least once. */
  notes: Record<string, Skill>;
  source: RoundSource;
  /** Names on the piano keys. */
  keyNames: boolean;
}

export const NEW_READING: Reading = {
  introduced: FIRST_NOTES,
  notes: {},
  source: "mix",
  keyNames: true,
};

const KEPT = 5;
const ENOUGH = 3;
/** Reading the note and finding its key in this time means it is not being counted out any more. */
const QUICK_MS = 4000;
const STALE_MS = 3 * 24 * 60 * 60 * 1000;
/** New notes join two at a time, once at most one of the others is still hard. */
const JOINING = 2;
const STILL_HARD = 1;

const typical = (times: number[]) => times.sort((a, b) => a - b)[Math.floor(times.length / 2)];

/** Right first time, quickly, and more than once. One slip among five is allowed. */
export function isKnown(skill: Skill | undefined): boolean {
  if (!skill || skill.recent.length < ENOUGH) return false;
  const times = skill.recent.filter((ms) => ms !== null);
  const slips = skill.recent.length - times.length;
  return slips <= (skill.recent.length > ENOUGH ? 1 : 0) && typical(times) <= QUICK_MS;
}

export const knows = (reading: Reading, note: StaffNote) => isKnown(reading.notes[note.id]);
export const hasMet = (reading: Reading, note: StaffNote) => note.id in reading.notes;

export const inPlay = ({ introduced }: Reading) => LEARNING_ORDER.slice(0, introduced);

/** Notes that can be read, in the order they are taught. */
export const knownNotes = (reading: Reading) =>
  LEARNING_ORDER.filter((note) => knows(reading, note));

/** Keys that are lit on the piano: some way of writing them is known. */
export function litKeys(reading: Reading): Set<number> {
  const lit = new Set<number>();
  for (const [id, skill] of Object.entries(reading.notes)) {
    if (!isKnown(skill)) continue;
    const [hand, name] = id.split(":");
    lit.add(staffNote(hand as StaffNote["hand"], name).midi);
  }
  return lit;
}

/** How much a note needs practice, from 0.5 for one that is known and fresh to 3 for a new one. */
export function need(reading: Reading, note: StaffNote, now: number): number {
  const skill = reading.notes[note.id];
  if (!skill) return 3;
  if (isKnown(skill)) return now - skill.at > STALE_MS ? 1.5 : 0.5;
  const slips = skill.recent.filter((ms) => ms === null).length;
  return 1.5 + slips / KEPT;
}

/** Notes a tune may use: those in play, and the sharps and flats of notes that are known. */
export const canAppear = (reading: Reading, note: StaffNote) =>
  hasMet(reading, note) ||
  inPlay(reading).some(({ id }) => id === note.id) ||
  (natural(note).id !== note.id && knows(reading, natural(note)));

/** Shown for the first time, with its name, so there is nothing to judge yet. */
export const meet = (reading: Reading, id: string, now: number): Reading =>
  id in reading.notes
    ? reading
    : { ...reading, notes: { ...reading.notes, [id]: { recent: [], at: now } } };

export function record(reading: Reading, id: string, ms: number | null, now: number): Reading {
  const recent = [...(reading.notes[id]?.recent ?? []), ms].slice(-KEPT);
  return { ...reading, notes: { ...reading.notes, [id]: { recent, at: now } } };
}

/** Called between rounds, so nothing new turns up halfway through one. */
export function grow(reading: Reading): Reading {
  const hard = inPlay(reading).filter((note) => !knows(reading, note)).length;
  if (hard > STILL_HARD) return reading;
  const introduced = Math.min(LEARNING_ORDER.length, reading.introduced + JOINING);
  return introduced === reading.introduced ? reading : { ...reading, introduced };
}

/** Accepts whatever an older or newer version stored and keeps what still makes sense. */
export function readReading(stored: unknown): Reading {
  const from = (typeof stored === "object" && stored !== null ? stored : {}) as Partial<
    Record<keyof Reading, unknown>
  >;
  const { introduced, source, keyNames } = from;
  const notes: Reading["notes"] = {};
  for (const [id, value] of Object.entries(from.notes ?? {})) {
    const { recent, at } = (value ?? {}) as Partial<Skill>;
    if (!/^(left|right):[A-G][#b]*\d$/.test(id) || !Array.isArray(recent)) continue;
    notes[id] = {
      recent: recent.filter((ms) => ms === null || Number.isFinite(ms)).slice(-KEPT),
      at: Number.isFinite(at) ? at! : 0,
    };
  }
  return {
    introduced: Number.isInteger(introduced)
      ? Math.min(LEARNING_ORDER.length, Math.max(FIRST_NOTES, introduced as number))
      : FIRST_NOTES,
    notes,
    source: source === "pieces" || source === "random" ? source : "mix",
    keyNames: typeof keyNames === "boolean" ? keyNames : true,
  };
}
