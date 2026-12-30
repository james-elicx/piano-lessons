// @vitest-environment jsdom
import { describe, expect, test } from "vite-plus/test";
import { importMusicXml } from "@/lib/import/musicxml";
import {
  attributes,
  endingStart,
  endingStop,
  lettered,
  line,
  repeatEnd,
  repeatStart,
  score,
  sign,
  tempo,
  words,
} from "./fixtures/musicxml/build";

const load = (xml: string) => importMusicXml(xml, "piece.musicxml").score;
/** Printed bar numbers in the order they are played. */
const order = (xml: string) =>
  load(xml)
    .measures.map((m) => m.number)
    .join(" ");

describe("repeats and endings", () => {
  test("a section between repeat signs, and one that repeats from the start", () => {
    expect(order(lettered({ 2: [repeatStart, ""], 3: ["", repeatEnd()] }, 4))).toBe("1 2 3 2 3 4");
    expect(order(lettered({ 2: ["", repeatEnd()], 4: ["", repeatEnd()] }, 5))).toBe(
      "1 2 1 2 3 4 3 4 5",
    );
  });

  test("a section played several times", () => {
    expect(order(lettered({ 2: ["", repeatEnd(4)] }, 3))).toBe("1 2 1 2 1 2 1 2 3");
  });

  test("first and second endings", () => {
    const xml = lettered(
      {
        3: [endingStart("1"), endingStop("1")],
        4: [endingStart("2"), endingStop("2", false)],
      },
      6,
    );
    expect(order(xml)).toBe("1 2 3 1 2 4 5 6");
  });

  test('an ending shared by passes "1, 2" and a third one', () => {
    const xml = lettered(
      {
        2: [endingStart("1, 2"), endingStop("1, 2")],
        3: [endingStart("3"), endingStop("3", false)],
      },
      4,
    );
    expect(order(xml)).toBe("1 2 1 2 1 3 4");
  });

  test("a first ending of several bars and a lone first ending", () => {
    const long = lettered(
      { 2: [endingStart("1"), ""], 3: ["", endingStop("1")], 4: [endingStart("2"), ""] },
      6,
    );
    expect(order(long)).toBe("1 2 3 1 4 5 6");
    const lone = lettered({ 2: [endingStart("1"), endingStop("1")] }, 4);
    expect(order(lone)).toBe("1 2 1 3 4");
  });

  test("a repeat sign on the last ending does not repeat again", () => {
    const xml = lettered(
      { 2: [endingStart("1"), endingStop("1")], 3: [endingStart("2"), endingStop("2")] },
      4,
    );
    expect(order(xml)).toBe("1 2 1 3 4");
  });

  test("two sections with endings, the first left open by the file", () => {
    const xml = lettered(
      {
        2: [endingStart("1"), endingStop("1")],
        3: [endingStart("2"), ""],
        4: [repeatStart, ""],
        5: [endingStart("1"), endingStop("1")],
        6: [endingStart("2"), endingStop("2", false)],
      },
      7,
    );
    expect(order(xml)).toBe("1 2 1 3 4 5 4 6 7");
  });

  test("repeated notes get new ids and passes, on a continuous timeline", () => {
    const piece = load(lettered({ 2: ["", repeatEnd()] }, 3));
    expect(piece.notes.map((n) => n.id)).toEqual([
      "note-1@1",
      "note-2@1",
      "note-1@2",
      "note-2@2",
      "note-3@1",
    ]);
    expect(piece.measures.map((m) => m.pass)).toEqual([1, 1, 2, 2, 1]);
    expect(piece.measures.map((m) => m.onset)).toEqual([0, 4, 8, 12, 16]);
    expect(piece.measures.map((m) => !!m.sectionStart)).toEqual([true, false, true, false, true]);
    expect(piece.length).toBe(20);
  });

  test("a tie into both endings holds in each", () => {
    const xml = score([
      {
        bars: [
          attributes() + line("C4:4~"),
          endingStart("1") + line("C4:4", { tie: "stop" }) + endingStop("1"),
          endingStart("2") + line("C4:4", { tie: "stop" }) + endingStop("2", false),
        ],
      },
    ]);
    const notes = load(xml).notes;
    expect(notes.map((n) => [n.onset, n.duration, n.tiedIds])).toEqual([
      [0, 8, ["note-2"]],
      [8, 8, ["note-3"]],
    ]);
  });

  test("a tie that leads past the repeat sign does not swallow the first note", () => {
    const xml = score([
      {
        bars: [
          attributes() + line("C4:4"),
          line("C4:4~") + repeatEnd(),
          line("C4:4", { tie: "stop" }),
        ],
      },
    ]);
    expect(load(xml).notes.map((n) => [n.onset, n.duration])).toEqual([
      [0, 4],
      [4, 4],
      [8, 4],
      [12, 8],
    ]);
  });
});

describe("jumps", () => {
  test("D.C. al Fine, without playing repeats again", () => {
    const xml = lettered(
      {
        2: ["", repeatEnd()],
        3: ["", words("Fine")],
        5: ["", words("D.C. al Fine", `<sound dacapo="yes"/>`)],
      },
      5,
    );
    expect(order(xml)).toBe("1 2 1 2 3 4 5 1 2 3");
  });

  test("D.S. al Coda by words and signs", () => {
    const xml = lettered(
      {
        2: [sign("segno"), ""],
        3: ["", words("To Coda")],
        5: ["", words("D.S. al Coda")],
        6: [sign("coda"), ""],
      },
      7,
    );
    expect(order(xml)).toBe("1 2 3 4 5 2 3 6 7");
  });

  test("D.S. al Coda by sound attributes only", () => {
    const xml = lettered(
      {
        2: [`<sound segno="s1"/>`, ""],
        3: ["", `<sound tocoda="c1"/>`],
        5: ["", `<sound dalsegno="s1"/>`],
        6: [`<sound coda="c1"/>`, ""],
      },
      6,
    );
    expect(order(xml)).toBe("1 2 3 4 5 2 3 6");
  });

  test("two coda signs without words: leave at the first, arrive at the second", () => {
    const xml = lettered(
      {
        2: ["", sign("coda")],
        4: ["", words("D.C. al Coda")],
        5: [sign("coda"), ""],
      },
      5,
    );
    // The first sign stands after the last note of bar 2, so it belongs to the start of bar 3.
    expect(order(xml)).toBe("1 2 3 4 1 2 5");
  });

  test("after a D.S. the last ending is played", () => {
    const xml = lettered(
      {
        2: [endingStart("1"), endingStop("1")],
        3: [endingStart("2"), endingStop("2", false)],
        4: ["", words("Fine")],
        5: ["", words("D.C. al Fine")],
      },
      5,
    );
    expect(order(xml)).toBe("1 2 1 3 4 5 1 3 4");
  });

  test("a D.S. without a sign is skipped with a warning", () => {
    const piece = load(lettered({ 3: ["", words("D.S. al Fine")] }, 3));
    expect(piece.measures).toHaveLength(3);
    expect(piece.warnings.map((w) => w.code)).toContain("unsupported");
  });

  test("repeat counts that never end fall back to playing as written", () => {
    const piece = load(lettered({ 2: ["", repeatEnd(100000)] }, 3));
    expect(piece.measures.map((m) => m.number)).toEqual(["1", "2", "3"]);
    expect(piece.warnings.map((w) => w.code)).toContain("unsupported");
  });

  test("tempo, key and time go back with the music", () => {
    const change = `<attributes><key><fifths>3</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time></attributes>`;
    const xml = score([
      {
        bars: [
          attributes() + tempo(80) + line("C4:4"),
          change + tempo(140) + line("C4:2"),
          line("C4:2") + words("D.C.", `<sound dacapo="yes"/>`),
        ],
      },
    ]);
    const piece = load(xml);
    expect(piece.tempos.slice(0, 3)).toEqual([
      { onset: 0, bpm: 80 },
      { onset: 4, bpm: 140 },
      { onset: 8, bpm: 80 },
    ]);
    expect(piece.keySignatures.map((k) => [k.onset, k.fifths])).toEqual([
      [0, 0],
      [4, 3],
      [8, 0],
      [12, 3],
    ]);
    expect(piece.timeSignatures.map((t) => [t.onset, t.beats])).toEqual([
      [0, 4],
      [4, 2],
      [8, 4],
      [12, 2],
    ]);
  });
});
