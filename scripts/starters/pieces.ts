import type { Source } from "./shorthand.ts";

const C_MAJOR = { fifths: 0, minor: false };
const bars = (...lines: string[]) => lines.join(" | ");

const warmUp: Source = {
  title: "C major warm-up",
  composer: "Exercise",
  key: C_MAJOR,
  time: [4, 4],
  tempo: 72,
  dynamics: { 0: "mf" },
  right: bars(
    "C4=1:q D4=2:q E4=3:q F4=1:q",
    "G4=2:q A4=3:q B4=4:q C5=5:q",
    "C5=5:q B4=4:q A4=3:q G4=2:q",
    "F4=1:q E4=3:q D4=2:q C4=1:q",
    "r:w",
    "r:w",
    "r:w",
    "r:w",
    "C4=1:q D4=2:q E4=3:q F4=1:q",
    "G4=2:q A4=3:q B4=4:q C5=5:q",
    "C5=5:q B4=4:q A4=3:q G4=2:q",
    "F4=1:q E4=3:q D4=2:q C4=1:q",
    "C4+E4+G4=1,3,5:h C4+F4+A4=1,3,5:h",
    "C4+E4+G4=1,3,5:h B3+D4+G4=1,2,5:h",
    "C4+E4+G4=1,3,5:w",
  ),
  left: bars(
    "r:w",
    "r:w",
    "r:w",
    "r:w",
    "C3=5:q D3=4:q E3=3:q F3=2:q",
    "G3=1:q A3=3:q B3=2:q C4=1:q",
    "C4=1:q B3=2:q A3=3:q G3=1:q",
    "F3=2:q E3=3:q D3=4:q C3=5:q",
    "C3=5:q D3=4:q E3=3:q F3=2:q",
    "G3=1:q A3=3:q B3=2:q C4=1:q",
    "C4=1:q B3=2:q A3=3:q G3=1:q",
    "F3=2:q E3=3:q D3=4:q C3=5:q",
    "C3+E3+G3=5,3,1:h C3+F3+A3=5,2,1:h",
    "C3+E3+G3=5,3,1:h B2+D3+G3=5,3,1:h",
    "C3+E3+G3=5,3,1:w",
  ),
};

const odeOpening = "E4=3:q E4:q F4=4:q G4=5:q | G4=5:q F4:q E4:q D4=2:q | C4=1:q C4:q D4:q E4=3:q";
const odeToJoy: Source = {
  title: "Ode to Joy (easy arrangement)",
  composer: "Ludwig van Beethoven",
  key: C_MAJOR,
  time: [4, 4],
  tempo: 88,
  dynamics: { 0: "mf", 8: "mp", 12: "f" },
  right: bars(
    odeOpening,
    "E4=3:q. D4=2:e D4:h",
    odeOpening,
    "D4=2:q. C4=1:e C4:h",
    "D4=2:q D4:q E4=3:q C4=1:q",
    "D4=2:q E4=3:e F4=4:e E4=3:q C4=1:q",
    "D4=2:q E4=3:e F4=4:e E4=3:q D4=2:q",
    "C4=1:q D4=2:q r:h",
    odeOpening,
    "D4=2:q. C4=1:e C4:h",
  ),
  // Both hands stay in one position: the left thumb takes the melody's one low G in bar 12.
  left: bars(
    "C3=5:w",
    "G3=1:w",
    "C3=5:w",
    "G3=1:w",
    "C3=5:w",
    "G3=1:w",
    "C3=5:w",
    "G3=1:h C3=5:h",
    "G3=1:h C3=5:h",
    "G3=1:h C3=5:h",
    "G3=1:h E3=3:h",
    "C3=5:h G3=1:h",
    "C3=5:w",
    "G3=1:w",
    "C3=5:w",
    "G3=1:h C3=5:h",
  ),
};

const canon: Source = {
  title: "Canon in D (easy arrangement)",
  composer: "Johann Pachelbel",
  key: { fifths: 2, minor: false },
  time: [4, 4],
  tempo: 72,
  dynamics: { 0: "p", 4: "mp", 8: "mf", 12: "p" },
  right: bars(
    "F#5=4:h E5=3:h",
    "D5=2:h C#5=1:h",
    "B4=3:h A4=2:h",
    "B4=3:h C#5=4:h",
    "D5+F#5=3,5:h C#5+E5=2,4:h",
    "B4+D5=1,3:h A4+C#5=1,3:h",
    "G4+B4=2,4:h F#4+A4=1,3:h",
    "G4+B4=2,4:h A4+C#5=3,5:h",
    "D5=1:q F#5=3:q A5=5:q G5=4:q",
    "F#5=3:q D5=1:q F#5=3:q E5=2:q",
    "D5=2:q B4=1:q D5=2:q A5=5:q",
    "G5=4:q B5=5:q A5=4:q G5=3:q",
    "A4+D5+F#5=1,2,4:w",
  ),
  left: bars(
    "D3=1:h A2=4:h",
    "B2=3:h F#2=5:h",
    "G2=4:h D3=1:h",
    "G2=4:h A2=3:h",
    "D3=5:q A3=1:q A2=5:q E3=1:q",
    "B2=5:q F#3=1:q F#2=5:q C#3=1:q",
    "G2=5:q D3=1:q D3=5:q A3=1:q",
    "G2=5:q D3=1:q A2=5:q E3=1:q",
    "D3=5:e A3=2:e D4=1:e A3:e A2=5:e E3=2:e A3=1:e E3:e",
    "B2=5:e F#3=2:e B3=1:e F#3:e F#2=5:e C#3=2:e F#3=1:e C#3:e",
    "G2=5:e D3=2:e G3=1:e D3:e D3=5:e A3=2:e D4=1:e A3:e",
    "G2=5:e D3=2:e G3=1:e D3:e A2=5:e E3=2:e A3=1:e E3:e",
    "D3+A3=5,1:w",
  ),
};

const minuet: Source = {
  title: "Minuet in G (first part)",
  composer: "Christian Petzold",
  key: { fifths: 1, minor: false },
  time: [3, 4],
  tempo: 104,
  dynamics: { 0: "mf", 8: "mp" },
  repeats: { end: 15 },
  right: bars(
    "D5=5:q G4=1:e A4=2:e B4=3:e C5=4:e",
    "D5=5:q G4=1:q G4:q",
    "E5=3:q C5=1:e D5=2:e E5=3:e F#5=4:e",
    "G5=5:q G4=1:q G4:q",
    "C5=4:q D5=5:e C5=4:e B4=3:e A4=2:e",
    "B4=3:q C5=4:e B4=3:e A4=2:e G4=1:e",
    "F#4=2:q G4=1:e A4=2:e B4=3:e G4=1:e",
    "A4=2:h.",
    "D5=5:q G4=1:e A4=2:e B4=3:e C5=4:e",
    "D5=5:q G4=1:q G4:q",
    "E5=3:q C5=1:e D5=2:e E5=3:e F#5=4:e",
    "G5=5:q G4=1:q G4:q",
    "C5=4:q D5=5:e C5=4:e B4=3:e A4=2:e",
    "B4=3:q C5=4:e B4=3:e A4=2:e G4=1:e",
    "A4=2:q B4=3:e A4=2:e G4=1:e F#4=2:e",
    "G4=1:h.",
  ),
  left: bars(
    "G3+B3+D4=5,3,1:h A3=4:q",
    "B3=3:h.",
    "C4=2:h.",
    "B3=3:h.",
    "A3=4:h.",
    "G3=5:h.",
    "D4=1:q B3=2:q G3=4:q",
    "D4=1:q D3=5:e C4=1:e B3=2:e A3=3:e",
    "B3=2:h A3=3:q",
    "G3=4:q B3=2:q G3=4:q",
    "C4=1:h.",
    "B3=2:q C4=1:e B3=2:e A3=3:e G3=4:e",
    "A3=3:h F#3=5:q",
    "G3=4:h B3=2:q",
    "C4=2:q D4=1:q D3=5:q",
    "G3=1:h G2=5:q",
  ),
};

/** Written for this app. */
const offbeats: Source = {
  title: "Off-beat study",
  composer: "Exercise",
  key: C_MAJOR,
  time: [4, 4],
  tempo: 80,
  dynamics: { 0: "mf", 8: "f", 11: "mf" },
  right: bars(
    "G4=4:e A4=5:q G4=4:e E4=2:q C4=1:q",
    "E4=1:e A4=4:q E4=1:e C5=5:h",
    "A4=4:e C5=5:q A4=4:e F4=2:h",
    "G4=3:e B4=5:q G4=3:e D4=1:h",
    "C4=1:q E4=3:q G4=5:e E4=3:e r:e A4=5:e~",
    "A4:q. E4=2:e C4=1:q r:e C5=5:e~",
    "C5:q. A4=4:e F4=2:q r:e B4=5:e~",
    "B4:h G4=3:q r:q",
    "C4=1:te E4=2:te G4=3:te C5=5:q C5=5:te G4=3:te E4=2:te C4=1:q",
    "E4=1:te A4=2:te C5=3:te E5=5:q E5=5:te C5=3:te A4=2:te E4=1:q",
    "F4=1:te A4=2:te C5=4:te C5=5:te A4=3:te F4=1:te G4=1:te B4=2:te D5=4:te D5=5:te B4=3:te G4=1:te",
    "E4+G4+C5=1,2,5:w",
  ),
  left: bars(
    ...[...Array(2)].flatMap(() => [
      "C3=5:q G3=2:q C4=1:q G3:q",
      "A2=5:q E3=2:q A3=1:q E3:q",
      "F2=5:q C3=2:q F3=1:q C3:q",
      "G2=5:q D3=2:q G3=1:q D3:q",
    ]),
    "C3=5:q G3=2:q C4=1:q G3:q",
    "A2=5:q E3=2:q A3=1:q E3:q",
    "F2=5:q C3=1:q G2=5:q D3=1:q",
    "C3+G3=5,1:w",
  ),
};

const furElise: Source = {
  title: "Für Elise (opening)",
  composer: "Ludwig van Beethoven",
  key: { fifths: 0, minor: true },
  time: [3, 8],
  tempo: 60,
  words: "Poco moto",
  dynamics: { 0: "pp" },
  upbeat: 0.5,
  repeats: { end: 8 },
  endings: [8, 9],
  shortBars: { 8: 1 },
  right: bars(
    "E5=5:s D#5=4:s",
    "E5=5:s D#5=4:s E5=5:s B4=2:s D5=4:s C5=3:s",
    "A4=1:e r:s C4=1:s E4=2:s A4=4:s",
    "B4=5:e r:s E4=1:s G#4=2:s B4=4:s",
    "C5=5:e r:s E4=1:s E5=5:s D#5=4:s",
    "E5=5:s D#5=4:s E5=5:s B4=2:s D5=4:s C5=3:s",
    "A4=1:e r:s C4=1:s E4=2:s A4=4:s",
    "B4=5:e r:s E4=1:s C5=3:s B4=2:s",
    "A4=1:q",
    "A4=1:q r:e",
  ),
  left: bars(
    "r:e",
    "r:e.  r:e.",
    "A2=5:s E3=2:s A3=1:s r:s r:e",
    "E2=5:s E3=2:s G#3=1:s r:s r:e",
    "A2=5:s E3=2:s A3=1:s r:s r:e",
    "r:e. r:e.",
    "A2=5:s E3=2:s A3=1:s r:s r:e",
    "E2=5:s E3=2:s G#3=1:s r:s r:e",
    "A2=5:s E3=2:s A3=1:s r:s",
    "A2=5:s E3=2:s A3=1:s r:s r:e",
  ),
};

/** Each bar of the prelude is one five-note chord, broken the same way twice. */
const PRELUDE_CHORDS = [
  "C4 E4 G4 C5 E5",
  "C4 D4 A4 D5 F5",
  "B3 D4 G4 D5 F5",
  "C4 E4 G4 C5 E5",
  "C4 E4 A4 E5 A5",
  "C4 D4 F#4 A4 D5",
  "B3 D4 G4 D5 G5",
  "B3 C4 E4 G4 C5",
  "A3 C4 E4 G4 C5",
  "D3 A3 D4 F#4 C5",
  "G3 B3 D4 G4 B4",
  "G3 Bb3 E4 G4 C#5",
  "F3 A3 D4 A4 D5",
  "F3 Ab3 D4 F4 B4",
  "E3 G3 C4 G4 C5",
  "E3 F3 A3 C4 F4",
  "D3 F3 A3 C4 F4",
  "G2 D3 G3 B3 F4",
  "C3 E3 G3 C4 E4",
].map((chord) => chord.split(" "));

const PRELUDE_FINGERS: Record<number, { right: [number, number, number]; left: [number, number] }> =
  {
    0: { right: [1, 2, 4], left: [2, 1] },
    1: { right: [1, 2, 4], left: [2, 1] },
    2: { right: [1, 3, 5], left: [3, 1] },
    4: { right: [1, 3, 5], left: [2, 1] },
    5: { right: [1, 2, 4], left: [3, 2] },
    7: { right: [1, 2, 5], left: [2, 1] },
    9: { right: [1, 2, 5], left: [5, 1] },
    12: { right: [1, 3, 5], left: [3, 1] },
    17: { right: [1, 2, 5], left: [5, 1] },
    18: { right: [1, 2, 4], left: [5, 3] },
  };

const preludeRight = PRELUDE_CHORDS.map(([, , a, b, c], bar) => {
  const [x, y, z] = (PRELUDE_FINGERS[bar]?.right ?? []).map((finger) => `=${finger}`);
  const again = `${a}:s ${b}:s ${c}:s`;
  return `r:e ${a}${x ?? ""}:s ${b}${y ?? ""}:s ${c}${z ?? ""}:s ${again} r:e ${again} ${again}`;
});
const preludeLeft = PRELUDE_CHORDS.map(([bass, second], bar) => {
  const [low, high] = (PRELUDE_FINGERS[bar]?.left ?? []).map((finger) => `=${finger}`);
  return {
    upper: `r:s ${second}${high ?? ""}:e.~ ${second}:q r:s ${second}:e.~ ${second}:q`,
    lower: `${bass}${low ?? ""}:h ${bass}:h`,
  };
});

const prelude: Source = {
  title: "Prelude in C, BWV 846 (opening)",
  composer: "Johann Sebastian Bach",
  key: C_MAJOR,
  time: [4, 4],
  tempo: 66,
  dynamics: { 0: "p" },
  right: bars(...preludeRight, "E4+G4+C5=1,2,5:w"),
  left: bars(...preludeLeft.map((bar) => bar.upper), "C3+G3=5,1:w"),
  leftLower: bars(...preludeLeft.map((bar) => bar.lower), "r:w"),
};

const triplet = (notes: string, fingers = "") => {
  const names = notes.split(" ");
  return names.map((name, i) => `${name}${fingers ? `=${fingers[i]}` : ""}:te`).join(" ");
};
const moonlight: Source = {
  title: "Moonlight Sonata (introduction)",
  composer: "Ludwig van Beethoven",
  key: { fifths: 4, minor: true },
  time: [4, 4],
  tempo: 54,
  words: "Adagio sostenuto",
  dynamics: { 0: "pp" },
  right: bars(
    [triplet("G#3 C#4 E4", "135"), ...Array(3).fill(triplet("G#3 C#4 E4"))].join(" "),
    Array(4).fill(triplet("G#3 C#4 E4")).join(" "),
    [
      triplet("A3 C#4 E4", "135"),
      triplet("A3 C#4 E4"),
      triplet("A3 D4 F#4", "124"),
      triplet("A3 D4 F#4"),
    ].join(" "),
    [
      triplet("G#3 B#3 F#4", "125"),
      triplet("G#3 C#4 E4", "124"),
      triplet("G#3 C#4 D#4", "124"),
      triplet("F#3 B#3 D#4", "124"),
    ].join(" "),
    [
      triplet("E3 G#3 C#4", "125"),
      triplet("G#3 C#4 E4", "135"),
      triplet("G#3 C#4 E4"),
      triplet("G#3 C#4 E4"),
    ].join(" "),
    "G#3+C#4+E4=1,3,5:w",
  ),
  left: bars(
    "C#2+C#3=5,1:w",
    "B1+B2=5,1:w",
    "A1+A2=5,1:h F#1+F#2=5,1:h",
    "G#1+G#2=5,1:h G#1+G#2:h",
    "C#2+G#2+C#3=5,2,1:w",
    "C#2+C#3=5,1:w",
  ),
};

/** File name in public/starters, without the extension. */
export const PIECES: Record<string, Source> = {
  "c-major-warm-up": warmUp,
  "ode-to-joy": odeToJoy,
  "canon-in-d": canon,
  "off-beat-study": offbeats,
  "minuet-in-g": minuet,
  "fur-elise": furElise,
  "prelude-in-c": prelude,
  "moonlight-sonata": moonlight,
};
