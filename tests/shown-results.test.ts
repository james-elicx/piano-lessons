import { expect, test } from "vite-plus/test";
import { ShownResults } from "@/lib/practice/shown";
import type { Judgement, NoteResult } from "@/lib/practice/types";

const result = (pass: number, judgement: Judgement): NoteResult => ({
  judgement,
  midi: 60,
  note: null,
  deltaMs: null,
  goodWithinMs: null,
  beat: 0,
  measure: 0,
  pass,
});
const judgements = (shown: ShownResults) => shown.results.map(({ judgement }) => judgement);

test("a loop keeps the results until a key is played", () => {
  const shown = new ShownResults();
  expect(shown.add(result(0, "late"))).toBe("same");
  expect(shown.add(result(0, "wrong"))).toBe("same");
  // Two loops go by while the learner looks.
  expect(shown.add(result(1, "missed"))).toBeNull();
  expect(shown.shows(1)).toBe(false);
  expect(shown.add(result(2, "missed"))).toBeNull();
  expect(judgements(shown)).toEqual(["late", "wrong"]);
  // Playing again brings in this loop alone, with what was missed in it so far.
  expect(shown.add(result(2, "early"))).toBe("new");
  expect(judgements(shown)).toEqual(["missed", "early"]);
  expect(shown.shows(2)).toBe(true);
});

test("a wrong key is playing too", () => {
  const shown = new ShownResults();
  shown.add(result(0, "good"));
  expect(shown.add(result(1, "wrong"))).toBe("new");
  expect(judgements(shown)).toEqual(["wrong"]);
});

test("the end of the last loop does not mix with a first note played early", () => {
  const shown = new ShownResults();
  shown.add(result(0, "good"));
  shown.add(result(1, "early"));
  expect(shown.add(result(0, "missed"))).toBeNull();
  expect(judgements(shown)).toEqual(["early"]);
});

test("starting over accepts passes from 0 again", () => {
  const shown = new ShownResults();
  shown.add(result(3, "good"));
  shown.clear();
  expect(shown.results).toEqual([]);
  expect(shown.shows(0)).toBe(true);
  expect(shown.add(result(0, "missed"))).toBe("same");
});
