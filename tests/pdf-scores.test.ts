// @vitest-environment jsdom
import { describe, expect, it } from "vite-plus/test";
import { importMusicXml } from "@/lib/import/musicxml";
import type { Bar, Event } from "@/scripts/pdf-scores/bars";
import { creditsOf } from "@/scripts/pdf-scores/credits";
import { toMusicXml } from "@/scripts/pdf-scores/musicxml";
import { SITES } from "@/scripts/pdf-scores/sites";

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
