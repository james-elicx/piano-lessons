import { barRange } from "@/lib/lesson/bars";
import { groupByOnset, TempoMap } from "@/lib/score/time";
import type { Hand, Score } from "@/lib/score/types";
import { staffNote, type StaffNote } from "./notes";

export interface TuneNote extends StaffNote {
  /** Seconds after the first note, and how long it sounds, at the written tempo. */
  at: number;
  seconds: number;
}

/** A few bars of one hand, one note at a time. */
export interface Tune {
  /** The same for the same bars of the same hand of a piece. */
  id: string;
  hand: Hand;
  notes: TuneNote[];
  /** "bars 5–8". */
  bars: string;
  /** It opens the piece, so it is the part people recognise. */
  opening: boolean;
  /** Four bars, or eight: where most melodies come to rest. */
  phrase: boolean;
}

export const SHORTEST_TUNE = 8;
export const LONGEST_TUNE = 20;
const FEWEST_KEYS = 3;
/** A silence longer than this, in quarter beats, ends a tune. */
const LONGEST_GAP = 4;

/**
 * Every stretch of whole bars that is a good length to read. Of a chord only the note that carries
 * the line is asked for: the top one in the right hand, the bottom one in the left.
 */
export function tunesFrom(score: Score): Tune[] {
  const tempo = new TempoMap(score.tempos);
  const tunes: Tune[] = [];
  const seen = new Set<string>();
  for (const hand of ["right", "left"] as const) {
    const line = groupByOnset(score.notes.filter((note) => note.hand === hand && !note.grace)).map(
      ({ notes }) => (hand === "right" ? notes[notes.length - 1] : notes[0]),
    );
    const firstOf = (measure: number) => line.findIndex((note) => note.measure >= measure);
    const opening = line[0]?.measure;

    for (const { index: first, pass } of score.measures) {
      const start = firstOf(first);
      if (pass > 1 || start < 0 || line[start].measure !== first) continue;
      for (let last = first; last < score.measures.length; last++) {
        if (score.measures[last].pass > 1) break;
        const next = firstOf(last + 1);
        const part = line.slice(start, next < 0 ? line.length : next);
        const broken = part.some(
          (note, i) => i > 0 && note.onset - part[i - 1].onset > LONGEST_GAP + 0.01,
        );
        if (part.length > LONGEST_TUNE || broken) break;
        // An empty bar at the end adds nothing.
        if (part.length < SHORTEST_TUNE || part[part.length - 1].measure !== last) continue;
        const names = part.map((note) => note.name).join(" ");
        if (new Set(part.map((note) => note.midi)).size < FEWEST_KEYS || seen.has(names)) continue;
        seen.add(names);
        const zero = tempo.toSeconds(part[0].onset);
        tunes.push({
          id: `${hand}:${first}-${last}`,
          hand,
          bars: barRange(score, first, last),
          opening: first === opening,
          phrase: (last - first + 1) % 4 === 0,
          notes: part.map((note) => ({
            ...staffNote(hand, note.name),
            at: tempo.toSeconds(note.onset) - zero,
            seconds: tempo.toSeconds(note.onset + note.duration) - tempo.toSeconds(note.onset),
          })),
        });
      }
    }
  }
  return tunes;
}
