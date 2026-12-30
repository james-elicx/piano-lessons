import type { PlayheadReader } from "@/lib/practice/playhead";
import type { Finger, Hand, HandSelection, Score } from "@/lib/score/types";

export interface KeyMark {
  hand: Hand;
  state: "now" | "done" | "next";
  finger?: Finger;
}

export type PressedKey = "right-key" | "wrong-key" | "neutral";

export interface PianoStageProps {
  /** Every note has a finger. */
  score: Score;
  playhead: PlayheadReader;
  /** The hand(s) being practised. The other hand's notes are dimmed and its hand is not shown. */
  hands: HandSelection;
  showHands: boolean;
  /** The lane of falling notes above the keys. */
  showNotes: boolean;
  /** Note names on the keys: "practice" labels only the keys the practised range uses. */
  showLabels: "none" | "practice" | "all";
  /** Midi range to frame. Changes glide. */
  range: [low: number, high: number];
  startBeat: number;
  endBeat: number;
  marks: ReadonlyMap<number, KeyMark>;
  /** When given, every other key is dark. */
  lit?: ReadonlySet<number>;
  /** Keys the learner is holding right now. */
  pressed: ReadonlyMap<number, PressedKey>;
  onKeyDown?(midi: number): void;
  onKeyUp?(midi: number): void;
  onReady?(): void;
}
