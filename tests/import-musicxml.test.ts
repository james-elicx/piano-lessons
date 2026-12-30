// @vitest-environment jsdom
import { describe, expect, test } from "vite-plus/test";
import { importMusicXml } from "@/lib/import/musicxml";
import type { ScoreNote } from "@/lib/score/types";
import {
  attributes,
  backup,
  forward,
  line,
  note,
  score,
  tempo,
  words,
} from "./fixtures/musicxml/build";

const load = (xml: string, name = "piece.musicxml") => importMusicXml(xml, name);
const one = (...bars: string[]) =>
  load(score([{ bars: [attributes() + bars[0], ...bars.slice(1)] }])).score;
/** "C4 0+1" is C4 at beat 0 for one beat. */
const show = (notes: ScoreNote[]) =>
  notes.map((n) => `${n.name} ${+n.onset.toFixed(4)}+${+n.duration.toFixed(4)}`);
const codes = (piece: { warnings: { code: string }[] }) => piece.warnings.map((w) => w.code);

describe("rhythm", () => {
  test("two voices on two staves with chords, dots and rests", () => {
    const { score: piece } = load(
      score([
        {
          bars: [
            attributes({ staves: 2 }) +
              tempo(120) +
              line("C5+E5:1.5 D5:0.5 R:2", { voice: 1, staff: 1 }) +
              backup(16) +
              forward(8) +
              line("G4:2", { voice: 2, staff: 1 }) +
              backup(16) +
              line("C3:4", { voice: 5, staff: 2 }),
          ],
        },
      ]),
    );
    expect(show(piece.notes)).toEqual(["C3 0+4", "C5 0+1.5", "E5 0+1.5", "D5 1.5+0.5", "G4 2+2"]);
    expect(piece.notes.map((n) => n.hand)).toEqual(["left", "right", "right", "right", "right"]);
    expect(piece.tempos).toEqual([{ onset: 0, bpm: 120 }]);
    expect(piece.warnings).toEqual([]);
  });

  test("divisions can change between and inside bars", () => {
    const piece = one(
      line("C4 D4 E4 F4"),
      "<attributes><divisions>480</divisions></attributes>" +
        note("G4", 960) +
        "<attributes><divisions>1</divisions></attributes>" +
        note("A4", 2),
    );
    expect(show(piece.notes).slice(4)).toEqual(["G4 4+2", "A4 6+2"]);
  });

  test("tuplets are exact even when the file rounds them", () => {
    const seven = (staff: number, pitch: string) =>
      Array.from({ length: 7 }, () =>
        note(pitch, 69, { type: "16th", tuplet: [7, 4], staff, voice: staff }),
      ).join("");
    const piece = load(
      score([
        {
          bars: [
            attributes({ divisions: 480, staves: 2, time: "2/4" }) +
              seven(1, "C5") +
              note("D5", 480, { type: "quarter", staff: 1 }) +
              backup(963) +
              note("C3", 480, { type: "quarter", staff: 2, voice: 5 }) +
              seven(2, "D3"),
            note("C4", 960, { type: "half" }),
          ],
        },
      ]),
    ).score;
    const c5 = piece.notes.filter((n) => n.name === "C5");
    c5.forEach((n, i) => expect(n.onset).toBeCloseTo(i / 7, 9));
    expect(piece.notes.find((n) => n.name === "D5")?.onset).toBe(1);
    expect(piece.measures[0].length).toBe(2);
    expect(piece.notes.at(-1)?.onset).toBe(2);
  });

  test("triplets against eighths meet on the beat for a whole piece", () => {
    const bar =
      Array.from({ length: 12 }, () =>
        note("E5", 4, { type: "eighth", tuplet: [3, 2], staff: 1 }),
      ).join("") +
      backup(48) +
      Array.from({ length: 8 }, () => note("C3", 6, { type: "eighth", staff: 2, voice: 5 })).join(
        "",
      );
    const piece = load(
      score([
        {
          bars: Array.from(
            { length: 300 },
            (_, i) => (i ? "" : attributes({ divisions: 12, staves: 2 })) + bar,
          ),
        },
      ]),
    ).score;
    const right = new Set(piece.notes.filter((n) => n.hand === "right").map((n) => n.onset));
    for (let beat = 0; beat < 1200; beat++) expect(right.has(beat)).toBe(true);
  });

  test("a missing duration is read from the note type", () => {
    const piece = one(line("C4").replace("<duration>4</duration>", "") + line("D4:2.0 E4"));
    expect(show(piece.notes)).toEqual(["C4 0+1", "D4 1+2", "E4 3+1"]);
  });

  test("cue notes, drums and hidden notes are skipped but keep their time", () => {
    const piece = one(
      note("C4", 4, { cue: true }) +
        `<note><unpitched><display-step>E</display-step><display-octave>4</display-octave></unpitched><duration>4</duration></note>` +
        note("D4", 4, { attributes: 'print-object="no"' }) +
        note("E4", 4),
    );
    expect(show(piece.notes)).toEqual(["E4 3+1"]);
  });
});

describe("bars", () => {
  test("a pickup bar is as long as its notes", () => {
    const { score: piece } = load(
      score([{ bars: [`!${attributes()}${line("G4")}`, line("C5:4"), line("C5:3")] }]),
    );
    expect(piece.measures.map((m) => [m.onset, m.length])).toEqual([
      [0, 1],
      [1, 4],
      [5, 3],
    ]);
    expect(piece.measures[0].number).toBe("0");
    expect(codes(piece)).toEqual(["tempo-assumed"]);
  });

  test("full-bar rests written as whole rests fit the time signature", () => {
    const rest = `<note><rest measure="yes"/><duration>16</duration></note>`;
    const piece = load(
      score([{ bars: [attributes({ time: "3/4" }) + rest, rest, line("C4:3"), ""] }]),
    ).score;
    expect(piece.measures.map((m) => m.length)).toEqual([3, 3, 3, 3]);
  });

  test("voices that disagree use the longest, and odd bars are named", () => {
    const piece = one(
      line("C4:4"),
      line("C4:4 D4") + backup(20) + line("C3:4", { voice: 2 }),
      line("E4:2"),
      line("F4:4"),
    );
    expect(piece.measures.map((m) => m.length)).toEqual([4, 5, 2, 4]);
    const warning = piece.warnings.find((w) => w.code === "bar-length");
    expect(warning?.message).toContain("Bars 2 and 3");
  });

  test("a bar split in two by a repeat is not odd", () => {
    const piece = one(line("C4:4"), line("C4:3"), line("D4"), line("E4:4"));
    expect(codes(piece)).not.toContain("bar-length");
  });

  test("time and key signatures, including 3+2/8 and free time", () => {
    const piece = load(
      score([
        {
          bars: [
            attributes({ time: "3+2/8", fifths: -3 }) + line("C4:2 D4:0.5"),
            `<attributes><key><fifths>2</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time></attributes>${line("E4:3")}`,
            `<attributes><time><senza-misura/></time></attributes>${line("E4:4 F4:4 G4:3")}`,
          ],
        },
      ]),
    ).score;
    expect(piece.timeSignatures).toEqual([
      { onset: 0, beats: 5, beatType: 8 },
      { onset: 2.5, beats: 3, beatType: 4 },
    ]);
    expect(piece.keySignatures).toEqual([
      { onset: 0, fifths: -3 },
      { onset: 2.5, fifths: 2 },
    ]);
    expect(piece.measures[2].length).toBe(11);
    expect(piece.measures.map((m) => !!m.sectionStart)).toEqual([true, true, false]);
  });
});

describe("ties", () => {
  test("a chord tied over two barlines is struck once", () => {
    const tied = one(
      line("C4+E4:4~"),
      ["C4", "E4"].map((p, i) => note(p, 16, { tie: "both", chord: i > 0 })).join(""),
      ["C4", "E4"].map((p, i) => note(p, 8, { tie: "stop", chord: i > 0 })).join("") + line("R:2"),
    );
    expect(show(tied.notes)).toEqual(["C4 0+10", "E4 0+10"]);
    expect(tied.notes.map((n) => n.tiedIds.length)).toEqual([2, 2]);
    expect(tied.notes[0].measure).toBe(0);
  });

  test("ties join across voices, and only when the pitch really continues", () => {
    const piece = one(
      note("C4", 16, { tie: "start", voice: 1 }),
      note("C4", 8, { tie: "stop", voice: 2 }) + note("C4", 8, { voice: 2 }),
    );
    expect(show(piece.notes)).toEqual(["C4 0+6", "C4 6+2"]);
  });

  test("files with only <tied> marks still join", () => {
    const strip = (xml: string) => xml.replace(/<tie [^>]*>/g, "");
    const piece = one(
      strip(note("C4", 16, { tie: "start" })),
      strip(note("C4", 16, { tie: "stop" })),
    );
    expect(show(piece.notes)).toEqual(["C4 0+8"]);
  });

  test("a written-out roll keeps every key down until the full chord ends", () => {
    const piece = one(
      note("C4", 4, { tie: "start" }) +
        note("E4", 4, { tie: "start" }) +
        note("G4", 4, { tie: "start" }) +
        ["C4", "E4", "G4"].map((p, i) => note(p, 4, { tie: "stop", chord: i > 0 })).join(""),
    );
    expect(show(piece.notes)).toEqual(["C4 0+4", "E4 1+3", "G4 2+2"]);
  });
});

describe("one key, one press", () => {
  test("voices sharing a notehead become one note that lights up both", () => {
    const piece = one(line("C4 D4:3") + backup(16) + line("C4:4", { voice: 2 }));
    expect(show(piece.notes)).toEqual(["C4 0+4", "D4 1+3"]);
    expect(piece.notes[0].tiedIds).toHaveLength(1);
  });

  test("both hands on the same key keep a note each", () => {
    const { score: piece } = load(
      score([
        {
          bars: [
            attributes({ staves: 2 }) +
              line("C4:4", { staff: 1 }) +
              backup(16) +
              line("C4:4", { staff: 2, voice: 5 }),
          ],
        },
      ]),
    );
    expect(piece.notes.map((n) => n.hand).sort()).toEqual(["left", "right"]);
  });

  test("a held key is let go when another voice strikes it again", () => {
    const piece = one(line("C4:4") + backup(16) + line("R:2 C4:2", { voice: 2 }));
    expect(show(piece.notes)).toEqual(["C4 0+2", "C4 2+2"]);
  });
});

describe("grace notes", () => {
  test("lead into the main note without moving it", () => {
    const piece = one(
      line("C4 R") +
        note("D4", 0, { grace: true, type: "eighth" }) +
        note("E4", 0, { grace: true, type: "eighth" }) +
        line("F4:2"),
    );
    expect(show(piece.notes)).toEqual(["C4 0+1", "D4 1.75+0.125", "E4 1.875+0.125", "F4 2+2"]);
    expect(piece.notes.map((n) => !!n.grace)).toEqual([false, true, true, false]);
  });

  test("never start before the piece", () => {
    const piece = one(note("B3", 0, { grace: true }) + line("C4:4"));
    expect(show(piece.notes)).toEqual(["B3 0+0.125", "C4 0+4"]);
  });

  test("tied to the main note count as that note", () => {
    const piece = one(
      line("R:2") + note("C4", 0, { grace: true, tie: "start" }) + note("C4", 8, { tie: "stop" }),
    );
    expect(show(piece.notes)).toEqual(["C4 2+2"]);
    expect(piece.notes[0].grace).toBeUndefined();
    expect(piece.notes[0].tiedIds).toHaveLength(1);
  });
});

describe("pitch", () => {
  test("keeps the written spelling", () => {
    const piece = one(line("Cb4 B#3 F##4 Bb3"));
    expect(piece.notes.map((n) => [n.name, n.midi])).toEqual([
      ["Cb4", 59],
      ["B#3", 60],
      ["F##4", 67],
      ["Bb3", 58],
    ]);
  });

  test("transposing parts sound where they should, octave lines change nothing", () => {
    const shifted = (transpose: string) =>
      load(
        score([
          {
            bars: [
              attributes({ extra: `<transpose>${transpose}</transpose>` }) +
                `<direction><direction-type><octave-shift type="down" size="8"/></direction-type></direction>` +
                line("C5:4"),
            ],
          },
        ]),
      ).score;
    const flat = shifted("<diatonic>-1</diatonic><chromatic>-2</chromatic>");
    expect(flat.notes[0]).toMatchObject({ midi: 70, name: "Bb4" });
    expect(codes(flat)).toContain("unsupported");
    const octave = shifted("<chromatic>0</chromatic><octave-change>-1</octave-change>");
    expect(octave.notes[0]).toMatchObject({ midi: 60, name: "C4" });
    expect(codes(octave)).not.toContain("unsupported");
    expect(
      one(
        `<direction><direction-type><octave-shift type="down" size="8"/></direction-type></direction>${line("C6:4")}`,
      ).notes[0].midi,
    ).toBe(84);
  });

  test("notes no piano has are left out with a warning", () => {
    const piece = one(line("C4:2 C9:2"));
    expect(piece.notes).toHaveLength(1);
    expect(codes(piece)).toContain("out-of-range");
  });
});

describe("fingering", () => {
  test("is read per note, ignoring substitutions", () => {
    const piece = one(
      note("C4", 8, { fingers: [1] }) +
        note("E4", 8, { fingers: [3], chord: true }) +
        note("G4", 8, { fingers: [4, 5] }),
    );
    expect(piece.notes.map((n) => [n.finger, n.fingerSource])).toEqual([
      [1, "score"],
      [3, "score"],
      [4, "score"],
    ]);
  });

  test("a stack of fingers on one note is spread over its chord", () => {
    const chord = (staff: number) =>
      note("C4", 16, { fingers: [5, 3, 1], staff, voice: staff }) +
      note("E4", 16, { chord: true, staff, voice: staff }) +
      note("G4", 16, { chord: true, staff, voice: staff });
    const { score: piece } = load(
      score([{ bars: [attributes({ staves: 2 }) + chord(1) + backup(16) + chord(2)] }]),
    );
    const fingers = (hand: string) =>
      piece.notes.filter((n) => n.hand === hand).map((n) => n.finger);
    expect(fingers("right")).toEqual([1, 3, 5]);
    expect(fingers("left")).toEqual([5, 3, 1]);
  });
});

describe("tempo", () => {
  test("metronome units are turned into quarters", () => {
    const mark = (unit: string, dot: string, value: string) =>
      `<direction><direction-type><metronome><beat-unit>${unit}</beat-unit>${dot}<per-minute>${value}</per-minute></metronome></direction-type></direction>`;
    const piece = one(
      mark("quarter", "<beat-unit-dot/>", "60") + line("C4:4"),
      line("C4:2") + mark("half", "", "c. 50-54") + line("C4:2"),
      mark("eighth", "", "120") + line("C4:4"),
    );
    expect(piece.tempos).toEqual([
      { onset: 0, bpm: 90 },
      { onset: 6, bpm: 100 },
      { onset: 8, bpm: 60 },
    ]);
    expect(codes(piece)).toEqual([]);
  });

  test("words are used only when there are no numbers", () => {
    const piece = one(words("Andante con moto") + line("C4:4"), words("Allegro") + line("C4:4"));
    expect(piece.tempos).toEqual([
      { onset: 0, bpm: 76 },
      { onset: 4, bpm: 132 },
    ]);
    expect(codes(piece)).toEqual(["tempo-assumed"]);
    const mixed = one(words("Allegro") + tempo(100) + line("C4:4"), words("rit.") + line("C4:4"));
    expect(mixed.tempos).toEqual([{ onset: 0, bpm: 100 }]);
  });

  test("nothing at all means 90, with a warning", () => {
    const piece = one(line("C4:4"));
    expect(piece.tempos).toEqual([{ onset: 0, bpm: 90 }]);
    expect(codes(piece)).toEqual(["tempo-assumed"]);
  });
});

describe("dynamics", () => {
  const mark = (name: string, staff = 1) =>
    `<direction><direction-type><dynamics><${name}/></dynamics></direction-type><staff>${staff}</staff></direction>`;
  const twoHands = (right: string, left: string) =>
    load(
      score([
        {
          bars: [
            attributes({ staves: 2 }) +
              right +
              line("C5:4", { staff: 1 }) +
              backup(16) +
              left +
              line("C3:4", { staff: 2, voice: 5 }),
          ],
        },
      ]),
    ).score.notes;

  test("get louder from pp to ff", () => {
    const { notes } = one(
      mark("pp") + line("C4 D4") + mark("mf") + line("E4") + mark("ff") + line("F4"),
    );
    expect(notes[0].velocity).toBe(notes[1].velocity);
    expect(notes[1].velocity).toBeLessThan(notes[2].velocity);
    expect(notes[2].velocity).toBeLessThan(notes[3].velocity);
    expect(one(line("C4:4")).notes[0].velocity).toBe(0.65);
  });

  test("one mark counts for both hands unless each has its own", () => {
    const [left, right] = twoHands(mark("pp"), "");
    expect(left.velocity).toBe(right.velocity);
    const [soft, loud] = twoHands(mark("ff"), mark("p", 2));
    expect(soft.velocity).toBeLessThan(loud.velocity);
  });
});
