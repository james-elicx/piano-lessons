import type { Hand, HandSelection, Score, ScoreNote, TempoMark, TimeSignature } from "./types";

/** Two onsets closer than this are the same moment. */
export const BEAT_EPSILON = 1e-4;

/** Converts between performed beats and seconds at the written tempo (speed 1). */
export class TempoMap {
  private readonly marks: { beat: number; bpm: number; seconds: number }[] = [];

  constructor(tempos: readonly TempoMark[]) {
    let seconds = 0;
    let previous: TempoMark | undefined;
    for (const mark of tempos.length ? tempos : [{ onset: 0, bpm: 90 }]) {
      if (previous) seconds += ((mark.onset - previous.onset) * 60) / previous.bpm;
      this.marks.push({ beat: mark.onset, bpm: mark.bpm, seconds });
      previous = mark;
    }
  }

  bpmAt(beat: number): number {
    return this.markAtBeat(beat).bpm;
  }

  toSeconds(beat: number): number {
    const mark = this.markAtBeat(beat);
    return mark.seconds + ((beat - mark.beat) * 60) / mark.bpm;
  }

  toBeat(seconds: number): number {
    let mark = this.marks[0];
    for (const next of this.marks) {
      if (next.seconds > seconds) break;
      mark = next;
    }
    return mark.beat + ((seconds - mark.seconds) * mark.bpm) / 60;
  }

  private markAtBeat(beat: number) {
    let mark = this.marks[0];
    for (const next of this.marks) {
      if (next.beat > beat + BEAT_EPSILON) break;
      mark = next;
    }
    return mark;
  }
}

export function timeSignatureAt(score: Score, beat: number): TimeSignature {
  let found = score.timeSignatures[0] ?? { onset: 0, beats: 4, beatType: 4 };
  for (const next of score.timeSignatures) {
    if (next.onset > beat + BEAT_EPSILON) break;
    found = next;
  }
  return found;
}

/** Length of one felt pulse in quarter beats: 1 in 4/4, 1.5 in 6/8, 2 in 2/2. */
export function pulseLength({ beats, beatType }: Pick<TimeSignature, "beats" | "beatType">) {
  const compound = beatType >= 8 && beats >= 6 && beats % 3 === 0;
  return (4 / beatType) * (compound ? 3 : 1);
}

/** Index of the performed measure containing `beat`, clamped to the piece. */
export function measureIndexAt(score: Score, beat: number): number {
  let low = 0;
  let high = score.measures.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (score.measures[middle].onset <= beat + BEAT_EPSILON) low = middle;
    else high = middle - 1;
  }
  return Math.max(0, low);
}

export const inHand = (hand: Hand, selection: HandSelection) =>
  selection === "both" || selection === hand;

export interface NoteGroup {
  beat: number;
  notes: ScoreNote[];
}

/** Notes grouped into moments (chords across both hands). `notes` must be sorted by onset. */
export function groupByOnset(notes: readonly ScoreNote[]): NoteGroup[] {
  const groups: NoteGroup[] = [];
  for (const note of notes) {
    const last = groups.at(-1);
    if (last && Math.abs(last.beat - note.onset) < BEAT_EPSILON) last.notes.push(note);
    else groups.push({ beat: note.onset, notes: [note] });
  }
  return groups;
}
