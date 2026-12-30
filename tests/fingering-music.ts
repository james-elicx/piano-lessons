import type { Finger, Hand, Score, ScoreNote } from "@/lib/score/types";

/**
 * Compact notation for fingering tests. Tokens are separated by spaces:
 * `C4`, `C4+E4+G4` (chord), `r` (rest), with `:2` for a length in beats and `=3` for a printed
 * finger. The default length is `step`.
 */
const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function midiOf(name: string): number {
  const [, step, accidentals, octave] = /^([A-G])([#bx]*)(-?\d)$/.exec(name)!;
  let midi = (Number(octave) + 1) * 12 + STEPS[step];
  for (const sign of accidentals) midi += sign === "#" ? 1 : sign === "x" ? 2 : -1;
  return midi;
}

type Voices = Partial<Record<Hand, string | string[]>>;

export function music(voices: Voices, step = 0.5): Score {
  const notes: ScoreNote[] = [];
  let serial = 0;
  for (const hand of ["right", "left"] as const) {
    for (const voice of [voices[hand] ?? []].flat()) {
      let at = 0;
      for (const token of voice.trim().split(/\s+/)) {
        const [pitches, length] = token.split(":");
        const duration = length ? Number(length) : step;
        for (const part of pitches === "r" ? [] : pitches.split("+")) {
          const [name, finger] = part.split("=");
          const id = `n${++serial}`;
          notes.push({
            id: `${id}@1`,
            sourceId: id,
            tiedIds: [],
            midi: midiOf(name),
            name,
            onset: at,
            duration,
            hand,
            velocity: 0.7,
            measure: Math.floor(at / 4),
            ...(finger ? { finger: Number(finger) as Finger, fingerSource: "score" as const } : {}),
          });
        }
        at += duration;
      }
    }
  }
  notes.sort((a, b) => a.onset - b.onset || a.midi - b.midi);
  return scoreOf(notes);
}

export function scoreOf(notes: ScoreNote[]): Score {
  const end = Math.max(4, ...notes.map((note) => note.onset + note.duration));
  const bars = Math.ceil(end / 4);
  return {
    version: 1,
    title: "",
    composer: "",
    notes,
    measures: Array.from({ length: bars }, (_, index) => ({
      index,
      sourceIndex: index,
      sourceId: `m${index}`,
      number: String(index + 1),
      onset: index * 4,
      length: 4,
      pass: 1,
    })),
    tempos: [{ onset: 0, bpm: 96 }],
    timeSignatures: [{ onset: 0, beats: 4, beatType: 4 }],
    keySignatures: [{ onset: 0, fifths: 0 }],
    length: bars * 4,
    warnings: [],
  };
}

/** Fingers of one hand in reading order; chords are written low to high, as in "1 3 135". */
export function fingersOf(score: Score, hand: Hand): string {
  const moments = new Map<number, string>();
  for (const note of score.notes) {
    if (note.hand !== hand) continue;
    moments.set(note.onset, (moments.get(note.onset) ?? "") + (note.finger ?? "?"));
  }
  return [...moments.values()].join(" ");
}

/** True when `got` matches `want`, where a token of `want` may list options: "2|4 1 2". */
export function matches(got: string, want: string): boolean {
  const played = got.split(" ");
  const wanted = want.trim().split(/\s+/);
  return (
    played.length === wanted.length && wanted.every((w, i) => w.split("|").includes(played[i]))
  );
}
