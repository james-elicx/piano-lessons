import { expect, test } from "vite-plus/test";
import {
  assignFingering,
  describePosition,
  handPositions,
  nextMove,
  positionAt,
} from "@/lib/fingering";
import { odeToJoy } from "@/lib/dev/fixture";
import type { Hand } from "@/lib/score/types";
import { midiOf, music } from "./fingering-music";

const positions = (voices: Partial<Record<Hand, string>>, step?: number) =>
  handPositions(assignFingering(music(voices, step)));
const spoken = (voices: Partial<Record<Hand, string>>) => positions(voices).map(describePosition);

test("a five-finger tune is one position", () => {
  const [only, ...rest] = positions({ right: "C4 E4 D4 F4 E4 G4 F4 D4 C4" });
  expect(rest).toEqual([]);
  expect(only).toMatchObject({ hand: "right", low: 60, high: 67, move: null, endBeat: 4.5 });
  expect(only.keys).toEqual({ 1: 60, 2: 62, 3: 64, 4: 65, 5: 67 });
});

test("a hand covers the keys under unused fingers too", () => {
  const [left] = positions({ left: "E3 D3 E3" });
  expect(left.high - left.low).toBeGreaterThanOrEqual(6);
  expect(left.low).toBeLessThanOrEqual(midiOf("D3"));
});

test("a scale passes the thumb under going up and crosses over coming down", () => {
  const scale = "C4 D4 E4 F4 G4 A4 B4 C5 B4 A4 G4 F4 E4 D4 C4";
  expect(positions({ right: scale }).map(({ move }) => move)).toEqual([
    null,
    { kind: "thumb-under", semitones: 5 },
    { kind: "cross-over", semitones: -5 },
  ]);
  expect(spoken({ right: scale })).toEqual([
    "Right thumb on C4",
    "Thumb under to F4",
    "Cross over: finger 3 to E4",
  ]);
});

test("jumps are described with the score's own spelling", () => {
  expect(spoken({ right: "C4 D4 E4 D4 C4:2 r:2 F5 G5 Ab5 Bb5 C6" })).toEqual([
    "Right thumb on C4",
    "Move up: thumb to F5",
  ]);
  expect(spoken({ left: "Eb3+Bb3:2 Ab2+Eb3:2" })).toEqual([
    "Left thumb on Bb3",
    "Move down: thumb to Eb3",
  ]);
});

test("a small slip of one finger is not a new position", () => {
  expect(positions({ left: "C3 G3 E3 G3 B2 G3 F3 G3 C3 G3 E3 G3" })).toHaveLength(1);
});

test("Ode to Joy stays put in the right hand", () => {
  const all = handPositions(odeToJoy().score);
  expect(all.filter(({ hand }) => hand === "right")).toHaveLength(1);
});

test("positions of a hand follow on from each other, and lookups agree with them", () => {
  const all = positions({
    right: "r:4 C4 D4 E4 F4 G4 A4 B4 C5 r:4 C6+E6:2 D4 E4 F4",
    left: "C2+C3:2 F2+F3:2 C3 G3 E3 G3 C3 G3 E3 G3 r:8 G2:2",
  });
  expect(all.map(({ startBeat }) => startBeat)).toEqual(
    all.map(({ startBeat }) => startBeat).sort((a, b) => a - b),
  );
  for (const hand of ["left", "right"] as const) {
    const mine = all.filter((position) => position.hand === hand);
    mine.forEach((position, i) => {
      const next = mine[i + 1] ?? null;
      if (next) expect(position.endBeat).toBe(next.startBeat);
      const middle = (position.startBeat + position.endBeat) / 2;
      for (const beat of [position.startBeat, middle]) {
        expect(positionAt(all, hand, beat)).toBe(position);
        expect(nextMove(all, hand, beat)).toBe(next);
      }
    });
    expect(positionAt(all, hand, 1000)).toBeNull();
  }
  expect(positionAt(all, "right", 1)).toBeNull();
  expect(describePosition(nextMove(all, "right", 1)!)).toBe("Right thumb on C4");
});

test("each finger has its own key, in order, inside the covered range", () => {
  const all = positions(
    {
      right: "C5:2 E5:1 G5:1 B4:1.5 C5:.25 D5:.25 C5:2 A5:2 G5:1 C6:1 G5:1 F5 E5 F5 E5:2",
      left: "D3 A3 D4 F#4 A2 E3 A3 C#4 B2 F#3 B3 D4 F#2 C#3 F#3 A3 G2 D3 G3 B3",
    },
    0.5,
  );
  for (const { keys, hand, low, high, startBeat } of all) {
    const played = Object.values(keys);
    const sorted = [...new Set(played)].sort((a, b) => (hand === "right" ? a - b : b - a));
    expect(played, `${hand} at ${startBeat}`).toEqual(sorted);
    expect(Math.min(...played)).toBeGreaterThanOrEqual(low);
    expect(Math.max(...played)).toBeLessThanOrEqual(high);
  }
});

test("an empty score has no positions", () => {
  expect(positions({})).toEqual([]);
  expect(positionAt([], "right", 0)).toBeNull();
});
