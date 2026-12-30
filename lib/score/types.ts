/**
 * The score model every other module reads. It is derived from MusicXML and never edited by hand:
 * the MusicXML stays the source of truth for engraving, this is the source of truth for playing.
 *
 * All positions and lengths are in quarter-note beats on the PERFORMED timeline, which has repeats,
 * endings and D.C./D.S. jumps already unrolled. Use `lib/score/time.ts` to convert to seconds.
 */

export type Hand = "left" | "right";
export type HandSelection = Hand | "both";
export type Finger = 1 | 2 | 3 | 4 | 5;

export interface ScoreNote {
  /** Unique on the performed timeline: `${sourceId}@${pass}`. A repeated bar gives new ids. */
  id: string;
  /** The `id` attribute of this note's <note> in the stored MusicXML, and so of its <g> in the SVG. */
  sourceId: string;
  /** Source ids of the notes tied onto this one. They light up with it but are not struck again. */
  tiedIds: string[];
  /** MIDI pitch, 21 (A0) to 108 (C8). */
  midi: number;
  /** Written spelling, for example "F#4" or "Bb3". Never respell it from `midi`. */
  name: string;
  onset: number;
  /** Sounding length with ties merged. Always > 0. */
  duration: number;
  hand: Hand;
  /** Missing until `assignFingering` has run. */
  finger?: Finger;
  fingerSource?: "score" | "auto";
  /** 0 to 1. */
  velocity: number;
  /** Index into `Score.measures` (performed measures). */
  measure: number;
  /** Decoration: shown and played by the app, never required from the learner. */
  grace?: boolean;
}

export interface PerformedMeasure {
  /** Position in `Score.measures`. */
  index: number;
  /** Position of the written measure in the MusicXML part, from 0. */
  sourceIndex: number;
  /** `id` attribute of the <measure> in the stored MusicXML and of its <g> in the SVG. */
  sourceId: string;
  /** Printed measure number. */
  number: string;
  onset: number;
  /** Actual length in quarter beats. A pickup bar is shorter than its time signature. */
  length: number;
  /** 1 for the first time this written measure is played, 2 for the second and so on. */
  pass: number;
  /** A double bar, repeat barline, rehearsal mark or key/time change starts here. */
  sectionStart?: boolean;
}

export interface TempoMark {
  onset: number;
  /** Quarter notes per minute. */
  bpm: number;
}

export interface TimeSignature {
  onset: number;
  beats: number;
  beatType: number;
}

export interface KeySignature {
  onset: number;
  /** -7 to 7. */
  fifths: number;
}

export type ImportWarningCode =
  | "hands-guessed"
  | "extra-parts"
  | "out-of-range"
  | "rhythm-estimated"
  | "bar-length"
  | "unsupported"
  | "tempo-assumed";

export interface ImportWarning {
  code: ImportWarningCode;
  /** One plain sentence for the learner. */
  message: string;
}

export interface Score {
  version: 1;
  title: string;
  composer: string;
  /** Sorted by onset, then midi. */
  notes: ScoreNote[];
  measures: PerformedMeasure[];
  /** First entry is always at onset 0. */
  tempos: TempoMark[];
  timeSignatures: TimeSignature[];
  keySignatures: KeySignature[];
  /** End of the last measure. */
  length: number;
  warnings: ImportWarning[];
}

/** What an importer returns. `musicxml` already carries the ids the score refers to. */
export interface ImportedPiece {
  score: Score;
  musicxml: string;
  /**
   * For a starter or an uploaded score, `fileName` is its URL. The last four kinds are from when the
   * catalogue was a folder.
   */
  source: {
    kind:
      | "musicxml"
      | "midi"
      | "starter"
      | "score"
      | "pdmx"
      | "gmajor"
      | "makingmusicfun"
      | "flowkey";
    fileName: string;
  };
}

/** Thrown for anything the learner can act on. `message` is shown as is. */
export class ImportError extends Error {
  constructor(
    message: string,
    readonly hint?: string,
  ) {
    super(message);
    this.name = "ImportError";
  }
}
