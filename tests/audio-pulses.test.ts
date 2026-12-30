import { expect, test } from "vite-plus/test";
import { countInPulses, metronomePulses } from "@/lib/audio/pulses";
import type { PerformedMeasure, Score, TimeSignature } from "@/lib/score/types";

/** A score with nothing but bars. `from` is the written bar when repeats make it differ. */
function barsOf(lengths: (number | { length: number; from: number })[], times: TimeSignature[]) {
  let onset = 0;
  const measures = lengths.map((bar, index): PerformedMeasure => {
    const { length, from } = typeof bar === "number" ? { length: bar, from: index } : bar;
    const measure = {
      index,
      sourceIndex: from,
      sourceId: `m${from}`,
      number: String(from),
      onset,
      length,
      pass: 1,
    };
    onset += length;
    return measure;
  });
  return { measures, timeSignatures: times } as Score;
}

const show = (pulses: { beat: number; accent: boolean }[]) =>
  pulses.map(({ beat, accent }) => `${beat}${accent ? "!" : ""}`).join(" ");

test("4/4 clicks four times with the accent on one", () => {
  const score = barsOf([4, 4], [{ onset: 0, beats: 4, beatType: 4 }]);
  expect(show(metronomePulses(score))).toBe("0! 1 2 3 4! 5 6 7");
});

test("6/8 clicks twice a bar", () => {
  const score = barsOf([3, 3], [{ onset: 0, beats: 6, beatType: 8 }]);
  expect(show(metronomePulses(score))).toBe("0! 1.5 3! 4.5");
});

test("a pickup is the end of a bar, so its accent waits for bar one", () => {
  const four = barsOf([1, 4], [{ onset: 0, beats: 4, beatType: 4 }]);
  expect(show(metronomePulses(four))).toBe("0 1! 2 3 4");
  // An eighth-note pickup in 6/8 falls between two pulses.
  const six = barsOf([0.5, 3], [{ onset: 0, beats: 6, beatType: 8 }]);
  expect(show(metronomePulses(six))).toBe("0.5! 2");
});

test("a bar split by a repeat sign keeps one accent, also when the repeat returns to a pickup", () => {
  const score = barsOf(
    [1, 4, 3, { length: 1, from: 0 }, { length: 4, from: 1 }, { length: 3, from: 2 }],
    [{ onset: 0, beats: 4, beatType: 4 }],
  );
  expect(show(metronomePulses(score))).toBe("0 1! 2 3 4 5! 6 7 8 9! 10 11 12 13! 14 15");
});

test("a change of time signature changes the clicks", () => {
  const score = barsOf(
    [3, 3],
    [
      { onset: 0, beats: 3, beatType: 4 },
      { onset: 3, beats: 6, beatType: 8 },
    ],
  );
  expect(show(metronomePulses(score))).toBe("0! 1 2 3! 4.5");
});

test("the count-in accents the place where a bar begins", () => {
  const score = barsOf([1, 4, 4], [{ onset: 0, beats: 4, beatType: 4 }]);
  expect(show(countInPulses(score, 1, 4))).toBe("-3! -2 -1 0");
  // Before a pickup on beat four: four, ONE, two, three.
  expect(show(countInPulses(score, 0, 4))).toBe("-4 -3! -2 -1");
  // From the third beat of a bar.
  expect(show(countInPulses(score, 3, 4))).toBe("-1 0 1! 2");
  // From between two pulses, after a pause: the nearest one stands for the beginning of the bar.
  expect(show(countInPulses(score, 5.25, 4))).toBe("1.25! 2.25 3.25 4.25");
  expect(show(countInPulses(score, 7.75, 4))).toBe("3.75 4.75! 5.75 6.75");
});
