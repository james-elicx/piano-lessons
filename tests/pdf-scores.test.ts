// @vitest-environment jsdom
import { describe, expect, it } from "vite-plus/test";
import { importMusicXml } from "@/lib/import/musicxml";
import { type Bar, type Event, readSystem } from "@/scripts/pdf-scores/bars";
import { creditsOf } from "@/scripts/pdf-scores/credits";
import type { Layout, Mark } from "@/scripts/pdf-scores/layout";
import { toMusicXml } from "@/scripts/pdf-scores/musicxml";
import { SITES } from "@/scripts/pdf-scores/sites";
import { numberedName } from "@/scripts/pdf-scores/smufl";

const note = (staff: number, onset: number, length: number, step: string, octave: number) =>
  ({
    staff,
    onset,
    length,
    x: onset,
    kind: { 1: "quarter", 2: "half", 4: "whole" }[length],
    dots: 0,
    notes: [{ step, octave, alter: 0, line: 0, head: {} }],
    stem: "up",
    beam: null,
    triplet: null,
    fullBar: false,
    voice: 1,
    octave: 0,
  }) as unknown as Event;

const bar = (events: Event[], change: Partial<Bar> = {}): Bar => ({
  events,
  length: 4,
  clefs: [null, null],
  clefChanges: [],
  fifths: null,
  time: null,
  newSystem: false,
  repeatStart: false,
  repeatEnd: false,
  finalLine: false,
  endingStart: null,
  endingStop: null,
  words: [],
  segno: false,
  coda: false,
  problem: null,
  ...change,
});

describe("what was read from a PDF", () => {
  it("becomes a score the app plays with both hands and its repeats", () => {
    const melody = ["C", "D", "E", "F"].map((step, i) => note(0, i, 1, step, 5));
    const bars = [
      bar([...melody, note(1, 0, 4, "C", 3)], {
        clefs: ["G", "F"],
        fifths: 0,
        time: { beats: 4, beatType: 4 },
      }),
      bar([note(0, 0, 4, "G", 5), note(1, 0, 4, "G", 3)], {
        endingStart: "1",
        endingStop: "1",
        repeatEnd: true,
      }),
      bar([note(0, 0, 4, "C", 5), note(1, 0, 4, "C", 3)], {
        endingStart: "2",
        endingStop: "2",
        finalLine: true,
      }),
    ];
    const { score } = importMusicXml(
      toMusicXml(bars, { title: "Song", composer: "Someone", staves: 2 }),
      "song.musicxml",
    );
    const played = (hand: string) =>
      score.notes.filter((note) => note.hand === hand).map((note) => note.midi);
    expect(played("right")).toEqual([72, 74, 76, 77, 79, 72, 74, 76, 77, 72]);
    expect(played("left")).toEqual([48, 55, 48, 48]);
  });
});

describe("a page", () => {
  /** Two systems of one staff with two bars each, lines 10 apart, a whole note in every bar. */
  const mark = (name: string, x: number, y: number, half = 6): Mark => ({
    name,
    x,
    y,
    x0: x - half,
    x1: x + half,
    y0: y - 5,
    y1: y + 5,
  });
  const down = (x: number, y0: number, y1: number) => ({ x0: x, x1: x, y0, y1, thickness: 1 });
  const systems = [100, 300].map((top) => ({
    space: 10,
    staves: [{ x0: 0, x1: 400, top, bottom: top + 40, space: 10 }],
  }));
  const layoutWith = (...more: Mark[]): Layout => ({
    systems,
    marks: [
      ...systems.flatMap(({ staves: [{ top }] }) => [
        mark("clef-g", 15, top + 20),
        mark("head-whole", 80, top + 20),
        mark("head-whole", 280, top + 20),
      ]),
      ...more,
    ],
    words: [],
    down: systems.flatMap(({ staves: [{ top }] }) =>
      [0, 200, 400].map((x) => down(x, top, top + 40)),
    ),
    across: [],
    beams: [],
    curves: [],
    unknown: [],
  });
  const read = (layout: Layout) => {
    const running = {
      fifths: 0,
      time: { beats: 4, beatType: 4 },
      clefs: [],
      beams: 0,
      written: { fifths: 0, time: "", clefs: [] },
    };
    return systems.flatMap((system) => readSystem(layout, system, running));
  };

  it("has the sign to jump to in the bar it stands over, in the system under it", () => {
    // Closer to the system above, as MuseScore prints it.
    const bars = read(layoutWith(mark("segno", 198, 200)));
    expect(bars.map(({ segno }) => segno)).toEqual([false, false, false, true]);
  });

  it("has small notes right before the note they lead to", () => {
    const bars = read(layoutWith(mark("grace", 262, 115, 4)));
    expect(bars.map(({ length }) => length)).toEqual([4, 4, 4, 4]);
    const [small, main] = bars[1].events;
    expect(small).toMatchObject({ grace: true, onset: 0, voice: main.voice });
    expect(small.notes[0]).toMatchObject({ step: "C", octave: 5 });
    expect(main.grace).toBeUndefined();
  });

  it("knows the symbols newer fonts have a number for, and no others", () => {
    const name = (text: string) => numberedName({ text } as Parameters<typeof numberedName>[0]);
    expect(["\ue050", "\ue0a4", "\ue084", "\ue4e6", "\ue261"].map(name)).toEqual([
      "clef-g",
      "head-black",
      "digit-4",
      "rest-8",
      "natural",
    ]);
    expect(name("\ue0f5")).toBeNull();
  });
});

describe("credits", () => {
  const usual = "Gilbert DeBenedetti";

  it("find the composer in the title or over the arranger", () => {
    expect(creditsOf("Für Elise (Beethoven)", [], usual)).toMatchObject({
      title: "Für Elise",
      composer: "Ludwig van Beethoven",
    });
    expect(
      creditsOf("Aura Lee", ["Music: George R. Poulton", "arr. Karolina Szurek"], usual),
    ).toMatchObject({ composer: "George R. Poulton", arranger: "Karolina Szurek" });
  });

  it("do not take a place or a second title for a person", () => {
    expect(creditsOf("Song", ["The Netherlands", `Arr: ${usual}`], usual).composer).toBe("");
    expect(creditsOf("Molly Malone (Cockles and Mussels)", [], usual)).toMatchObject({
      title: "Molly Malone (Cockles and Mussels)",
      composer: "",
    });
  });

  it("know folk music", () => {
    expect(creditsOf("Keel Row (Scottish Folk Song)", [], usual)).toMatchObject({
      title: "Keel Row",
      composer: "Traditional",
    });
  });
});

describe("titles", () => {
  const gmajor = (title: string) =>
    SITES.gmajor.title(`<title>\n${title} — Free Piano Music!</title>`);

  it("lose the notes to teachers", () => {
    expect(gmajor("Harmonious Blacksmith, Theme--by G.F. Handel")).toBe(
      "Harmonious Blacksmith, Theme",
    );
    expect(gmajor("Clair de lune (arranged) by Debussy")).toBe("Clair de lune");
    expect(gmajor("Jingle Bells (Short Version)")).toBe("Jingle Bells");
    expect(gmajor("Un Canadien Errant / Once a Canadian Lad")).toBe(
      "Un Canadien Errant / Once a Canadian Lad",
    );
  });

  it("have their accents", () => {
    expect(
      SITES.makingmusicfun.title("<h1>The First No&euml;l | Free Easy Piano Sheet Music</h1>"),
    ).toBe("The First Noël");
  });
});
