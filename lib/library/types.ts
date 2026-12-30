import type { Score } from "@/lib/score/types";
import type { ImportedPiece } from "@/lib/score/types";

export interface StoredPiece {
  id: string;
  addedAt: number;
  lastPractisedAt: number | null;
  musicxml: string;
  /** Fingering is already filled in. */
  score: Score;
  source: ImportedPiece["source"];
}

/** What the library list needs, without the heavy score and MusicXML. */
export interface PieceSummary {
  id: string;
  title: string;
  composer: string;
  addedAt: number;
  lastPractisedAt: number | null;
  source: StoredPiece["source"];
  bars: number;
  seconds: number;
  /** 0 to 1: share of lesson steps passed. */
  progress: number;
}
