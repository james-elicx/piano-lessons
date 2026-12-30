import type { Hand, HandSelection, ScoreNote } from "@/lib/score/types";

/**
 * listen: the app plays, nothing is expected.
 * wait:   the playhead moves at practice tempo, then holds at each moment until it is played.
 *         The learner sets the pace: timing says whether the note lengths are in proportion and even,
 *         not whether they agree with the practice tempo.
 * tempo:  the playhead never stops. Every note is judged against the beat.
 */
export type PracticeMode = "listen" | "wait" | "tempo";

export interface PracticeConfig {
  mode: PracticeMode;
  /** The hand(s) the learner plays. */
  hands: HandSelection;
  /** Practised range in performed beats: start inclusive, end exclusive. */
  startBeat: number;
  endBeat: number;
  /** 1 is the written tempo. 0.25 to 1.5. */
  speed: number;
  loop: boolean;
  /** Count-in in pulses, before a tempo or listen pass starts and before tempo mode goes on after a
   * pause. 0 for none. */
  countInPulses: number;
}

/** Every `now` is a DOMHighResTimeStamp in ms (performance.now()), the timebase of MIDI events. */
export type Now = number;

export type Judgement = "good" | "early" | "late" | "missed" | "wrong";

export interface NoteResult {
  judgement: Judgement;
  midi: number;
  /** The score note, or null for a wrong key. */
  note: ScoreNote | null;
  /** Played minus expected, in real ms. Negative is early. Null when missed or wrong. In wait mode a
   * note is expected its written length after the one before, at the learner's own recent pace. */
  deltaMs: number | null;
  /** How far from the expected moment still counts as "good", in ms. Null without a delta. */
  goodWithinMs: number | null;
  /** Where in the piece it belongs (the expected onset, or the playhead for a wrong key). */
  beat: number;
  measure: number;
  /** The pass it belongs to, counted like `PracticeSnapshot.passes`: equal to it for the pass being
   * played, one more for the first notes of the next loop played just before this one closes. */
  pass: number;
}

/** The moment the learner has to play next. */
export interface Gate {
  beat: number;
  notes: ScoreNote[];
  /** Pitches of this gate already played and accepted. */
  done: number[];
}

export type PracticeStatus = "idle" | "count-in" | "running" | "waiting" | "paused" | "finished";

export interface PracticeSnapshot {
  status: PracticeStatus;
  /** Playhead in performed beats. During a count-in it runs up to `countIn.to` from below it. */
  beat: number;
  gate: Gate | null;
  /** During a count-in: which pulse is sounding (from 1), how many there are, and the beat they lead
   * to: the start of the range, or where the learner paused. */
  countIn: { pulse: number; of: number; to: number } | null;
  /** Passes completed since `start`, for loops. */
  passes: number;
}

export interface MeasureStats {
  /** Index into Score.measures. */
  measure: number;
  expected: number;
  hit: number;
  /** Hits judged "good". */
  onTime: number;
  missed: number;
  wrong: number;
  /** Mean of deltaMs over hits, or null without any. */
  meanDeltaMs: number | null;
}

export type Tendency = "steady" | "rushing" | "dragging" | "uneven";

export interface PassSummary {
  mode: PracticeMode;
  hands: HandSelection;
  speed: number;
  startBeat: number;
  endBeat: number;
  expected: number;
  hit: number;
  missed: number;
  wrong: number;
  /** 0 to 1: right notes. Wrong keys lower it. */
  accuracy: number;
  /** 0 to 1: share of hits judged "good". */
  timing: number;
  /** Mean and standard deviation of deltaMs over hits. */
  meanDeltaMs: number;
  spreadMs: number;
  tendency: Tendency;
  byHand: Record<
    Hand,
    { expected: number; hit: number; onTime: number; meanDeltaMs: number | null }
  >;
  measures: MeasureStats[];
  /** Measure index with the most trouble, or null for a clean pass. */
  weakestMeasure: number | null;
}

export type PracticeEvent =
  | { type: "result"; result: NoteResult }
  | { type: "gate"; gate: Gate | null }
  | { type: "status"; status: PracticeStatus }
  | { type: "pass"; summary: PassSummary; /** Counted like `NoteResult.pass`. */ pass: number };
