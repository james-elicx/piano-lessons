import { beforeAll, describe, expect, test } from "vite-plus/test";
import { demoStudy, longStudy } from "@/components/sheet/demo-piece";
import type { Engraver } from "@/components/sheet/engrave";
import type { EngravedSheet } from "@/components/sheet/engraving";
import { loadEngraver } from "@/components/sheet/load-engraver";
import { SheetTimeline } from "@/components/sheet/timeline";
import { writtenTimes } from "@/components/sheet/written-times";
import { odeToJoy } from "@/lib/dev/fixture";
import type { Score } from "@/lib/score/types";

let engraver: Engraver;
beforeAll(async () => {
  engraver = await loadEngraver();
});

function engrave(piece: { score: Score; musicxml: string }, width = 1240, height = 280, zoom = 1) {
  const sheet = engraver.engrave({ musicxml: piece.musicxml, width, height, zoom });
  return { sheet, timeline: new SheetTimeline(piece.score, sheet, writtenTimes(piece.musicxml)) };
}
const headOf = (sheet: EngravedSheet, id: string) =>
  sheet.systems.flatMap((system, index) =>
    system.heads[id] ? [{ ...system.heads[id], system: index }] : [],
  )[0];

describe("engraving", () => {
  test("prints every bar once, in order, with a notehead for every note", () => {
    const piece = demoStudy();
    const { sheet } = engrave(piece);
    expect(sheet.systems.flatMap((system) => system.measures.map((measure) => measure.id))).toEqual(
      Array.from({ length: 12 }, (_, i) => `m${i + 1}`),
    );
    for (const note of piece.score.notes)
      for (const id of [note.sourceId, ...note.tiedIds])
        expect(headOf(sheet, id), id).toBeDefined();
  });

  test.each([
    [1400, 356],
    [1240, 276],
    [780, 476],
    [362, 276],
    [362, 226],
  ])("a whole grand staff always fits a window of %i by %i", (width, height) => {
    for (const piece of [odeToJoy(), demoStudy()]) {
      for (const zoom of [1, 1.6]) {
        const { sheet } = engrave(piece, width, height, zoom);
        for (const system of sheet.systems) {
          expect(system.height).toBeLessThanOrEqual(height * 1.02);
          expect(system.width).toBeCloseTo(width, 0);
        }
      }
    }
  });

  test("notes with names in them are printed larger and still fit", () => {
    const { musicxml } = odeToJoy();
    const request = { musicxml, width: 1356, height: 340, zoom: 1 };
    const plain = engraver.engrave(request);
    const named = engraver.engrave({ ...request, names: true });
    expect(named.space).toBeGreaterThan(plain.space * 1.2);
    for (const system of named.systems) expect(system.height).toBeLessThanOrEqual(340 * 1.02);
  });

  test("the same score can be laid out again at another width", () => {
    const wide = engrave(longStudy(48), 1400).sheet.systems.length;
    const narrow = engrave(longStudy(48), 700).sheet.systems.length;
    expect(narrow).toBeGreaterThan(wide * 1.5);
  });
});

describe("cursor", () => {
  test("stands on the notehead at every onset, in both passes of a repeat", () => {
    const piece = demoStudy();
    const { sheet, timeline } = engrave(piece);
    for (const note of piece.score.notes) {
      const head = headOf(sheet, note.sourceId);
      const position = timeline.at(note.onset)!;
      expect(position.system).toBe(head.system);
      expect(Math.abs(position.x - head.x), note.id).toBeLessThan(sheet.space * 1.3);
    }
    // Bar 1 is played again as performed bar 9.
    expect(timeline.at(32)).toMatchObject({ system: 0, x: timeline.at(0)!.x, measure: 8 });
  });

  test("never moves backwards inside a system and moves evenly between two notes", () => {
    const { timeline } = engrave(odeToJoy());
    const [a, middle, b] = [timeline.at(1)!, timeline.at(1.5)!, timeline.at(2)!];
    expect(middle.x).toBeCloseTo((a.x + b.x) / 2);
    let previous = timeline.at(0)!;
    for (let beat = 0; beat < 32; beat += 0.05) {
      const now = timeline.at(beat)!;
      if (now.system === previous.system) expect(now.x).toBeGreaterThanOrEqual(previous.x);
      else expect(now.system).toBe(previous.system + 1);
      previous = now;
    }
  });

  test("passes rests and tied notes when they are due", () => {
    const piece = demoStudy();
    const { sheet, timeline } = engrave(piece);
    // Bar 3 ends with a crotchet rest on beat 4.
    const restX = Object.values(sheet.systems[0].rests)[0];
    expect(timeline.at(11)!.x).toBeCloseTo(restX, 0);
    // The A of bar 6 is tied over: its second notehead opens bar 7.
    const tied = piece.score.notes.find((note) => note.tiedIds.length)!;
    expect(timeline.at(24)!.x).toBeCloseTo(headOf(sheet, tied.tiedIds[0]).x, 0);
  });
});

describe("bars under the pointer", () => {
  test("a click lands on the nearest moment of the bar", () => {
    const { sheet, timeline } = engrave(odeToJoy());
    const third = headOf(sheet, "n3");
    expect(timeline.beatNear(0, third.x + 5)).toBe(2);
    expect(timeline.beatNear(0, 0)).toBe(0);
  });

  test("a click stays in the pass that is being played", () => {
    const { timeline } = engrave(demoStudy());
    expect(timeline.performedMeasure("m3", 1)).toBe(2);
    expect(timeline.performedMeasure("m3", 9)).toBe(10);
    // Bar 10 comes after the repeat and is only played once.
    expect(timeline.performedMeasure("m10", 1)).toBe(16);
  });

  test("a selection takes the shortest way through repeats and endings", () => {
    const { timeline } = engrave(demoStudy());
    expect(timeline.performedRange("m2", "m4")).toEqual([1, 3]);
    expect(timeline.performedRange("m4", "m2")).toEqual([1, 3]);
    // Into the second ending means from the second time through.
    expect(timeline.performedRange("m6", "m9")).toEqual([13, 15]);
  });
});
