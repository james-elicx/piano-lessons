import type { Finger, Hand, Score, ScoreNote } from "@/lib/score/types";

/**
 * A stress test for the stage, not music: black keys, tenths, fast runs, a crossing of the hands,
 * leaps, repeats, grace notes, long holds, 3/4 and a tempo change.
 */
type Line = [bar: number, hand: Hand, steps: string];

// Each token is pitch+pitch:length:fingers. "r" is a rest. "~" before a pitch is a grace note.
const LINES: Line[] = [
  // F sharp major scale in sixteenths over held tenths
  [
    0,
    "right",
    "F#4:.25:2 G#4:.25:3 A#4:.25:4 B4:.25:1 C#5:.25:2 D#5:.25:3 E#5:.25:4 F#5:.25:5 E#5:.25:4 D#5:.25:3 C#5:.25:2 B4:.25:1 A#4:.25:4 G#4:.25:3 F#4:.5:2",
  ],
  [0, "left", "F#2+C#3+A#3:2:5,2,1 C#3+F#3+B3:2:5,3,1"],
  // Wide chords on black and white keys
  [
    1,
    "right",
    "F#4+A#4+C#5+F#5:1:1,2,4,5 Eb4+G4+Bb4+Eb5:1:1,2,3,5 D4+F4+A4+D5:1:1,2,3,5 C4+E4+G4+C5:1:1,2,3,5",
  ],
  [1, "left", "F#2+F#3:1:5,1 Eb2+Eb3:1:5,1 D2+D3:1:5,1 C2+C3:1:5,1"],
  // The left hand climbs over the right
  [2, "right", "C4+E4+G4:4:1,3,5"],
  [2, "left", "C3:.5:5 G3:.5:2 C5:.5:2 E5:.5:1 C5:.5:2 G3:.5:2 C3:1:5"],
  // Repeated notes, a grace note, a leap
  [3, "right", "A4:.5:3 A4:.5:2 A4:.5:1 ~B4:.12:4 A4:.5:3 A5:1:5 A4:1:1"],
  [3, "left", "A2:4:5"],
  [3, "left", "r:1 E3:1:2 C3:1:3 E3:1:2"],
  // 3/4 from here, thumb passing on black keys
  [4, "right", "Bb4:.5:2 C5:.5:3 D5:.5:1 Eb5:.5:2 F5:.5:3 G5:.5:4"],
  [4, "left", "Bb2:1:5 D3+F3:1:3,1 D3+F3:1:3,1"],
  [5, "right", "Ab5:1.5:5 G5:.5:4 Eb5:1:2"],
  [5, "left", "Ab2:1:5 C3+Eb3:1:3,1 C3+Eb3:1:3,1"],
];
const LENGTHS = [4, 4, 4, 4, 3, 3];
const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function midiOf(name: string): number {
  const [, step, accidental, octave] = /^([A-G])([#b]?)(\d)$/.exec(name)!;
  const shift = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  return (Number(octave) + 1) * 12 + STEPS[step] + shift;
}

export function stressScore(): Score {
  const starts = LENGTHS.map((_, i) => LENGTHS.slice(0, i).reduce((a, b) => a + b, 0));
  const notes: ScoreNote[] = [];
  for (const [bar, hand, steps] of LINES) {
    let at = starts[bar];
    for (const token of steps.split(" ")) {
      const [pitches, length, fingers] = token.split(":");
      const grace = pitches.startsWith("~");
      const duration = Number(length);
      if (pitches !== "r")
        pitches
          .replace("~", "")
          .split("+")
          .forEach((name, i) => {
            const id = `s${notes.length}`;
            notes.push({
              id: `${id}@1`,
              sourceId: id,
              tiedIds: [],
              midi: midiOf(name),
              name,
              onset: grace ? at - duration : at,
              duration,
              hand,
              finger: Number(fingers.split(",")[i]) as Finger,
              fingerSource: "score",
              velocity: 0.7,
              measure: bar,
              grace: grace || undefined,
            });
          });
      if (!grace) at += duration;
    }
  }
  notes.sort((a, b) => a.onset - b.onset || a.midi - b.midi);
  return {
    version: 1,
    title: "Stage stress test",
    composer: "",
    notes,
    measures: LENGTHS.map((length, index) => ({
      index,
      sourceIndex: index,
      sourceId: `b${index}`,
      number: String(index + 1),
      onset: starts[index],
      length,
      pass: 1,
    })),
    tempos: [
      { onset: 0, bpm: 84 },
      { onset: 16, bpm: 108 },
    ],
    timeSignatures: [
      { onset: 0, beats: 4, beatType: 4 },
      { onset: 16, beats: 3, beatType: 4 },
    ],
    keySignatures: [{ onset: 0, fifths: 0 }],
    length: 22,
    warnings: [],
  };
}
