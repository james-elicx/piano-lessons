import type { Finger, Hand } from "@/lib/score/types";

/** The music as written: one entry per printed bar, with positions in ticks from its start. */
export interface WrittenPiece {
  ticksPerQuarter: number;
  measures: WrittenMeasure[];
  /** True when any tempo is given as a number rather than a word. */
  hasTempo: boolean;
  transposedBy: number;
  outOfRange: number;
}

export interface WrittenMeasure {
  sourceId: string;
  number: string;
  implicit: boolean;
  /** Length in ticks that is played. */
  length: number;
  /** Length the time signature asks for, or null in free time. */
  nominal: number | null;
  notes: WrittenNote[];
  tempos: { tick: number; bpm: number; fromWords: boolean }[];
  time: { beats: number; beatType: number } | null;
  keys: { tick: number; fifths: number }[];
  repeatStart: boolean;
  /** Number of times the section ending here is played, or null without a repeat sign. */
  repeatEnd: number | null;
  /** Passes on which this bar is played, or null outside an ending. */
  ending: number[] | null;
  endingStart: boolean;
  rehearsal: boolean;
  /** A double or final barline closes this bar. */
  strongEnd: boolean;
  strongStart: boolean;
  /** Sign ids, or an empty string for a sign without one. */
  segno: string | null;
  coda: string | null;
  codaTick: number;
  toCoda: string | null;
  fine: boolean;
  jump: Jump | null;
}

export interface Jump {
  to: "start" | "segno";
  /** Id of the segno, when the file names it. */
  target: string;
  until: "fine" | "coda" | null;
  withRepeats: boolean;
}

export interface WrittenNote {
  sourceId: string;
  tick: number;
  duration: number;
  midi: number;
  name: string;
  part: number;
  staff: number;
  voice: string;
  hand: Hand;
  finger?: Finger;
  velocity: number;
  grace: boolean;
  tieStart: boolean;
  tieStop: boolean;
}
