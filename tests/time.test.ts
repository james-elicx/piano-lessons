import { expect, test } from "vite-plus/test";
import { pulseLength, TempoMap } from "@/lib/score/time";

test("tempo map converts both ways across a tempo change", () => {
  const map = new TempoMap([
    { onset: 0, bpm: 60 },
    { onset: 4, bpm: 120 },
  ]);
  expect(map.toSeconds(4)).toBe(4);
  expect(map.toSeconds(6)).toBe(5);
  for (const beat of [0, 1.5, 4, 7.25]) expect(map.toBeat(map.toSeconds(beat))).toBeCloseTo(beat);
});

test("compound metres are felt in dotted quarters", () => {
  expect(pulseLength({ beats: 6, beatType: 8 })).toBe(1.5);
  expect(pulseLength({ beats: 3, beatType: 8 })).toBe(0.5);
  expect(pulseLength({ beats: 3, beatType: 4 })).toBe(1);
});
