import type { HandSelection } from "@/lib/score/types";
import type { PassSummary, PracticeMode } from "@/lib/practice/types";

export type StepKind =
  /** Hear it and watch the hands. */
  | "listen"
  /** One hand, the app waits. */
  | "hand"
  /** Both hands, the app waits. */
  | "together"
  /** In time with the beat, below or at full speed. */
  | "tempo"
  /** This section run on from the one before it. */
  | "join"
  /** The whole piece. */
  | "perform";

export interface StepGoal {
  /** Minimum PassSummary.accuracy, 0 to 1. */
  accuracy: number;
  /** Minimum PassSummary.timing, 0 to 1. 0 when timing is shown but not required. */
  timing: number;
  /** Passing passes needed. */
  passes: number;
}

export interface LessonStep {
  /** Stable for the same score, so progress survives a reload. */
  id: string;
  sectionId: string;
  kind: StepKind;
  /** Short and concrete: "Right hand", "Hands together", "In time, 60%". */
  title: string;
  /** One sentence telling the learner what to do. */
  instruction: string;
  mode: PracticeMode;
  hands: HandSelection;
  speed: number;
  startBeat: number;
  endBeat: number;
  goal: StepGoal;
}

export interface LessonSection {
  id: string;
  /** "Bars 1–4", using printed bar numbers. */
  title: string;
  /** Performed measure indexes, inclusive. */
  startMeasure: number;
  endMeasure: number;
  startBeat: number;
  endBeat: number;
  /** An earlier section with the same notes, so the learner already knows this one. */
  sameAs: string | null;
  /** 1 (easy) to 5 (hard), relative to beginner and intermediate playing. */
  difficulty: 1 | 2 | 3 | 4 | 5;
  steps: LessonStep[];
}

export interface Lesson {
  sections: LessonSection[];
  /** Every step in teaching order. */
  steps: LessonStep[];
}

export interface StepProgress {
  passes: number;
  passed: boolean;
  bestAccuracy: number;
  bestTiming: number;
  lastPlayedAt: number;
}

export interface PieceProgress {
  pieceId: string;
  steps: Record<string, StepProgress>;
  lastStepId: string | null;
}

/** What to do after a pass. */
export type NextAction =
  | { type: "next-step"; stepId: string }
  | { type: "repeat" }
  | { type: "slower"; speed: number }
  | { type: "faster"; speed: number }
  | { type: "one-hand"; hands: "left" | "right" }
  | { type: "focus-bars"; startBeat: number; endBeat: number; label: string }
  | { type: "finished" };

export interface Advice {
  passed: boolean;
  /** A few words: "Clean pass", "Right notes, rushing". */
  headline: string;
  /** One or two sentences naming what happened and where. */
  detail: string;
  /** Best first. Never empty. */
  actions: NextAction[];
  summary: PassSummary;
}
