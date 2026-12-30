import type { Hand } from "@/lib/score/types";

/** Accepted fingerings. `want` may list options where teachers and editions differ. */
export interface FingeringCase {
  name: string;
  hand: Hand;
  notes: string;
  want: string;
}

const rows = (hand: Hand, text: string): FingeringCase[] =>
  text
    .trim()
    .split("\n")
    .map((row) => {
      const [name, notes, want] = row.split("/").map((cell) => cell.trim());
      return { name: `${hand} ${name}`, hand, notes, want };
    });

const SPELLING: Record<string, string> = {
  "C major": "C D E F G A B",
  "G major": "G A B C D E F#",
  "D major": "D E F# G A B C#",
  "A major": "A B C# D E F# G#",
  "E major": "E F# G# A B C# D#",
  "B major": "B C# D# E F# G# A#",
  "F major": "F G A Bb C D E",
  "Bb major": "Bb C D Eb F G A",
  "Eb major": "Eb F G Ab Bb C D",
  "Ab major": "Ab Bb C Db Eb F G",
  "Db major": "Db Eb F Gb Ab Bb C",
  "F# major": "F# G# A# B C# D# E#",
  "A minor": "A B C D E F G#",
  "E minor": "E F# G A B C D#",
  "D minor": "D E F G A Bb C#",
  "G minor": "G A Bb C D Eb F#",
  "C minor": "C D Eb F G Ab B",
  "F minor": "F G Ab Bb C Db E",
  "B minor": "B C# D E F# G A#",
  "F# minor": "F# G# A B C# D E#",
  "C# minor": "C# D# E F# G# A B#",
  "Bb minor": "Bb C Db Eb F Gb A",
  "Eb minor": "Eb F Gb Ab Bb Cb D",
};

/** Two octaves up: standard fingering for each hand. Minor scales are harmonic. */
const SCALES: Record<string, [right: string, left: string]> = {
  "C major": ["1 2 3 1 2 3 4 1 2 3 1 2 3 4 5", "5 4 3 2 1 3 2 1 4 3 2 1 3 2 1"],
  "B major": ["1 2 3 1 2 3 4 1 2 3 1 2 3 4 5", "4 3 2 1 4 3 2 1 3 2 1 4 3 2 1"],
  "F major": ["1 2 3 4 1 2 3 1 2 3 4 1 2 3 4", "5 4 3 2 1 3 2 1 4 3 2 1 3 2 1"],
  "Bb major": ["2|4 1 2 3 1 2 3 4 1 2 3 1 2 3 4", "3 2 1 4 3 2 1 3 2 1 4 3 2 1 3|2"],
  "Eb major": ["3|2 1 2 3 4 1 2 3 1 2 3 4 1 2 3", "3 2 1 4 3 2 1 3 2 1 4 3 2 1 3|2"],
  "Ab major": ["3|2 4|3 1 2 3 1 2 3 4 1 2 3 1 2 3", "3 2 1 4 3 2 1 3 2 1 4 3 2 1 3|2"],
  "Db major": ["2 3 1 2 3 4 1 2 3 1 2 3 4 1 2", "3 2 1 4 3 2 1 3 2 1 4 3 2 1 3|2"],
  "F# major": ["2 3 4 1 2 3 1 2 3 4 1 2 3 1 2", "4 3 2 1 3 2 1 4 3 2 1 3 2 1 4|2|3"],
  "B minor": ["1 2 3 1 2 3 4 1 2 3 1 2 3 4 5", "4 3 2 1 4 3 2 1 3 2 1 4 3 2 1"],
  "F# minor": ["3|2 4|3 1 2 3 1 2 3 4 1 2 3 1 2 3", "4 3 2 1 3 2 1 4 3 2 1 3 2 1 4|2|3"],
  "C# minor": ["3|2 4|3 1 2 3 1 2 3 4 1 2 3 1 2 3", "3 2 1 4 3 2 1 3 2 1 4 3 2 1 3|2"],
  "Bb minor": ["2|4 1 2 3 1 2 3 4 1 2 3 1 2 3 4", "2|3 1 3 2 1 4 3 2 1 3 2 1 4 3 2"],
  "Eb minor": ["3|2 1 2 3 4 1 2 3 1 2 3 4 1 2 3", "2|3 1 4 3 2 1 3 2 1 4 3 2 1 3 2"],
};
for (const key of ["G major", "D major", "A major", "E major"]) SCALES[key] = SCALES["C major"];
for (const key of ["A minor", "E minor", "D minor", "G minor", "C minor"])
  SCALES[key] = SCALES["C major"];
SCALES["F minor"] = SCALES["F major"];

/** Names going up from `octave`, turning the octave over at each C (Cb and B# included). */
function climb(letters: string[], count: number, octave: number): string[] {
  const order = "CDEFGAB";
  const out: string[] = [];
  let previous = -1;
  for (let i = 0; i < count; i++) {
    const name = letters[i % letters.length];
    const place = order.indexOf(name[0]);
    if (place < previous) octave++;
    previous = place;
    out.push(name + octave);
  }
  return out;
}

const reversed = (text: string) => text.split(" ").reverse().join(" ");

export const scaleCases: FingeringCase[] = Object.entries(SCALES).flatMap(([key, wants]) =>
  (["right", "left"] as const).flatMap((hand, i) => {
    const notes = climb(SPELLING[key].split(" "), 15, hand === "right" ? 4 : 2).join(" ");
    // Coming back down does not repeat the top note.
    const upDown = `${notes} ${reversed(notes).split(" ").slice(1).join(" ")}`;
    const want = `${wants[i]} ${reversed(wants[i]).split(" ").slice(1).join(" ")}`;
    return [
      { name: `${hand} ${key} up`, hand, notes, want: wants[i] },
      { name: `${hand} ${key} down`, hand, notes: reversed(notes), want: reversed(wants[i]) },
      { name: `${hand} ${key} up and down`, hand, notes: upDown, want },
    ];
  }),
);

export const patternCases: FingeringCase[] = [
  ...rows(
    "right",
    `
    one octave C / C4 D4 E4 F4 G4 A4 B4 C5 / 1 2 3 1 2 3 4 5
    one octave F / F4 G4 A4 Bb4 C5 D5 E5 F5 / 1 2 3 4 1 2 3 4
    chromatic / C4 C#4 D4 D#4 E4 F4 F#4 G4 G#4 A4 A#4 B4 C5 / 1 3 1 3 1 2 3 1 3 1 3 1 2
    chromatic down / C5 B4 A#4 A4 G#4 G4 F#4 F4 E4 D#4 D4 C#4 C4 / 2 1 3 1 3 1 3 2 1 3 1 3 1
    five fingers in C / C4 D4 E4 F4 G4 F4 E4 D4 C4 / 1 2 3 4 5 4 3 2 1
    five fingers in D / D4 E4 F#4 G4 A4 G4 F#4 E4 D4 / 1 2 3 4 5 4 3 2 1
    five fingers in Eb / Eb4 F4 G4 Ab4 Bb4 Ab4 G4 F4 Eb4 / 1 2 3 4 5 4 3 2 1
    five fingers, thirds / C4 E4 D4 F4 E4 G4 F4 D4 C4 / 1 3 2 4 3 5 4 2 1
    five fingers in A minor / A4 B4 C5 D5 E5 C5 A4 / 1 2 3 4 5 3 1
    root triad / C4+E4+G4 / 135
    first inversion / E4+G4+C5 / 125
    second inversion / G4+C5+E5 / 135
    D triad / D4+F#4+A4 / 135
    F# triad / F#4+A#4+C#5 / 135
    inversions climbing / C4+E4+G4 E4+G4+C5 G4+C5+E5 C5+E5+G5 / 135 125 135 135
    dominant seventh / G4+B4+D5+F5 / 1235
    I IV V7 I / C4+E4+G4:2 C4+F4+A4:2 B3+F4+G4:2 C4+E4+G4:2 / 135 135 145 135
    octave / C4+C5 / 15
    octaves moving / C4+C5 D4+D5 E4+E5 F4+F5 / 15 15 15 15
    octave with triad / C4+E4+G4+C5 / 1235
    broken triad / C4 E4 G4 E4 C4 / 1 3 5 3 1
    broken first inversion / E4 G4 C5 G4 E4 / 1 2 5 2 1
    arpeggio one octave / C4 E4 G4 C5 G4 E4 C4 / 1 2 3 5 3 2 1
    arpeggio two octaves / C4 E4 G4 C5 E5 G5 C6 / 1 2 3 1 2 3 5
    arpeggio D / D4 F#4 A4 D5 F#5 A5 D6 / 1 2 3 1 2 3 5
    arpeggio down / C6 G5 E5 C5 G4 E4 C4 / 5 3 2 1 3 2 1
    arpeggio Bb / Bb3 D4 F4 Bb4 D5 F5 Bb5 / 2 1 2 4 1 2 4
    arpeggio Eb / Eb4 G4 Bb4 Eb5 G5 Bb5 Eb6 / 2 1 2 4 1 2 4
    repeated note / C4:2 E4 E4 E4 E4 F4 / 1 3 3 3 3 4
    Ode to Joy / E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4 / 3 3 4 5 5 4 3 2 1 1 2 3 3 2 2
    Mary had a little lamb / E4 D4 C4 D4 E4 E4 E4 D4 D4 D4 E4 G4 G4 / 3 2 1 2 3 3 3 2 2 2 3 5 5
    Jingle Bells / E4 E4 E4 E4 E4 E4 E4 G4 C4 D4 E4 / 3 3 3 3 3 3 3 5 1 2 3
    When the saints / C4 E4 F4 G4 C4 E4 F4 G4 / 1 3 4 5 1 3 4 5
    Minuet in G / D5:1 G4 A4 B4 C5 D5:1 G4:1 G4:1 / 5 1 2 3 4 5 1 1
    Für Elise / E5 D#5 E5 D#5 E5 B4 D5 C5 A4:1 / 5 4 5 4 5 2 4 3 1
    Für Elise bar 3 / A4:1 r C4 E4 A4 B4:1 r E4 G#4 B4 C5:1 / 1|4|5 1 2 3|4 5 1 2 3|4 5
    Hanon 1 / C4 E4 F4 G4 A4 G4 F4 E4 D4 F4 G4 A4 B4 A4 G4 F4 E4 / 1 2 3 4 5 4 3 2 1 2 3 4 5 4 3 2 1
    Hanon 2 / C4 E4 A4 G4 F4 G4 F4 E4 D4 F4 B4 A4 G4 A4 G4 F4 E4 / 1 2 5 4 3 4 3 2 1 2 5 4 3 4 3 2 1
    Hanon 3 / C4 E4 A4 G4 F4 E4 F4 G4 D4 F4 B4 A4 G4 F4 G4 A4 E4 / 1 2 5 4 3 2 3 4 1 2 5 4 3 2 3 4 1
    Bach Invention 1 / r C4 D4 E4 F4 D4 E4 C4 G4:1 C5:1 / 1 2 3 4 2 3 1 5|4|3 5
    six notes up and back / C4 D4 E4 F4 G4 A4 G4 F4 E4 D4 C4 / 1 2 3 1 2 3 2 1 3 2 1
    thirds in position / C4+E4 D4+F4 E4+G4 D4+F4 C4+E4 / 13 24 35 24 13
    sixths / C4+A4 D4+B4 E4+C5 / 15 15 15
    broken octaves / C4 C5 D4 D5 E4 E5 / 1 5 1 5 1 5
    broken seventh / C4 E4 G4 Bb4 C5 Bb4 G4 E4 C4 / 1 2 3 4 5 4 3 2 1
    five fingers in F# / F#4 G#4 A#4 B4 C#5 B4 A#4 G#4 F#4 / 1 2 3 4 5 4 3 2 1
    five fingers in Bb minor / Bb3 C4 Db4 Eb4 F4 Eb4 Db4 C4 Bb3 / 1 2 3 4 5 4 3 2 1
  `,
  ),
  ...rows(
    "left",
    `
    one octave C / C3 D3 E3 F3 G3 A3 B3 C4 / 5 4 3 2 1 3 2 1
    one octave C down / C4 B3 A3 G3 F3 E3 D3 C3 / 1 2 3 1 2 3 4 5
    chromatic / C3 C#3 D3 D#3 E3 F3 F#3 G3 G#3 A3 A#3 B3 C4 / 1 3 1 3 2 1 3 1 3 1 3 2 1
    five fingers in C / C3 D3 E3 F3 G3 F3 E3 D3 C3 / 5 4 3 2 1 2 3 4 5
    five fingers in G / G2 A2 B2 C3 D3 C3 B2 A2 G2 / 5 4 3 2 1 2 3 4 5
    root triad / C3+E3+G3 / 531
    first inversion / E3+G3+C4 / 531
    second inversion / G2+C3+E3 / 521
    dominant seventh / G2+B2+D3+F3 / 5321
    I IV V7 I / C3+E3+G3:2 C3+F3+A3:2 B2+F3+G3:2 C3+E3+G3:2 / 531 521 521 531
    octave / C2+C3 / 51
    octaves moving / C2+C3 F2+F3 G2+G3 C2+C3 / 51 51 51 51
    fifth and sixth / C3+G3:1 C3+A3:1 C3+G3:1 / 51|52 51 51|52
    Alberti / C3 G3 E3 G3 C3 G3 E3 G3 / 5 1 3 1 5 1 3 1
    Alberti to V / C3 G3 E3 G3 B2 G3 F3 G3 C3 G3 E3 G3 / 5 1 3 1 5 1 2 1 5 1 3 1
    broken triad / C3 E3 G3 E3 C3 / 5 3 1 3 5
    broken octave / C2 C3 C2 C3 / 5 1 5 1
    arpeggio one octave / C3 E3 G3 C4 / 5 4|3 2 1
    arpeggio two octaves / C2 E2 G2 C3 E3 G3 C4 / 5 4|3 2 1 4|3 2 1
    arpeggio D / D2 F#2 A2 D3 F#3 A3 D4 / 5 3 2 1 3 2 1
    arpeggio Eb / Eb2 G2 Bb2 Eb3 G3 Bb3 Eb4 / 2 1 4 2 1 4 2
    arpeggio Bb / Bb1 D2 F2 Bb2 D3 F3 Bb3 / 3 2 1 3 2 1 3|2
    root fifth octave / C2 G2 C3 G2 / 5 2 1 2
    waltz bass / C3:1 E3+G3:1 E3+G3:1 C3:1 E3+G3:1 E3+G3:1 / 5 31 31 5 31 31
    Hanon 1 / C3 E3 F3 G3 A3 G3 F3 E3 D3 F3 G3 A3 B3 A3 G3 F3 E3 / 5 4 3 2 1 2 3 4 5 4 3 2 1 2 3 4 5
    Hanon 2 / C3 E3 A3 G3 F3 G3 F3 E3 D3 F3 B3 A3 G3 A3 G3 F3 E3 / 5 3|4 1 2 3 2 3 4 5 3|4 1 2 3 2 3 4 5
    thirds in position / C3+E3 D3+F3 E3+G3 D3+F3 C3+E3 / 53 42 31 42 53
    five fingers in Bb / Bb2 C3 D3 Eb3 F3 Eb3 D3 C3 Bb2 / 5 4 3 2 1 2 3 4 5
    broken octaves / C2 C3 D2 D3 E2 E3 / 5 1 5 1 5 1
    tenth accompaniment / A2 E3 A3 E3 A2 / 5 2 1 2 5
  `,
  ),
];
