import { describe, expect, test } from "vite-plus/test";
import { assignFingering, handPositions } from "@/lib/fingering";
import type { Finger, Hand, Score, ScoreNote } from "@/lib/score/types";
import { odeToJoy } from "@/lib/dev/fixture";
import { patternCases, scaleCases } from "./fingering-cases";
import { fingersOf, matches, music, scoreOf } from "./fingering-music";

const play = (hand: Hand, notes: string | string[], step?: number) =>
  fingersOf(assignFingering(music({ [hand]: notes }, step)), hand);

describe("standard fingerings", () => {
  // Quavers, then quarter notes: a slow tempo must not change what a teacher would write.
  for (const step of [0.25, 0.5, 1]) {
    test(`two-octave scales, notes of ${step} beats`, () => {
      for (const { name, hand, notes, want } of scaleCases) {
        const got = play(hand, notes, step);
        expect(matches(got, want), `${name}: got ${got}, want ${want}`).toBe(true);
      }
    });
  }
  test.each(patternCases)("$name", ({ hand, notes, want }) => {
    const got = play(hand, notes);
    expect(matches(got, want), `got ${got}, want ${want}`).toBe(true);
  });
});

describe("held notes", () => {
  test("a held thumb leaves the melody to the other fingers", () => {
    const got = play("right", ["C4:4", "r:1 E4:1 F4:1 G4:1"], 1);
    expect(matches(got, "1 2|3 3|4 4|5")).toBe(true);
  });
  test("a held bass keeps the little finger down", () => {
    expect(play("left", ["C3:4", "r:1 G3:1 E3:1 G3:1"])).toBe("5 1 3 1");
  });
  test("no finger is asked for two keys at once", () => {
    const score = assignFingering(
      music({ right: ["G4:2 F4:2 E4:4", "C5:1 D5:1 D5:1 B4:1 C5 D5 E5 D5 C5:2"] }),
    );
    for (const a of score.notes)
      for (const b of score.notes)
        if (a !== b && b.onset >= a.onset && b.onset < a.onset + a.duration)
          expect(a.finger, `${a.name} and ${b.name} at ${b.onset}`).not.toBe(b.finger);
  });
});

describe("printed fingerings", () => {
  test("are kept, and the rest follow from them", () => {
    const score = assignFingering(music({ right: "C4=2 D4 E4 F4" }));
    expect(fingersOf(score, "right")).toBe("2 3 4 5");
    expect(score.notes.map((note) => note.fingerSource)).toEqual(["score", "auto", "auto", "auto"]);
  });
  test("survive even when they are awkward or contradict each other", () => {
    const score = assignFingering(music({ right: "C4=5+E4=1+G4 C4=1+E4=1 G4=4" }));
    expect(score.notes[0].finger).toBe(5);
    expect(score.notes[1].finger).toBe(1);
    expect(fingersOf(score, "right").split(" ").slice(1)).toEqual(["11", "4"]);
  });
  test("a fully fingered score comes back unchanged", () => {
    const { score } = odeToJoy();
    expect(assignFingering(score)).toEqual(score);
  });
});

test("the input score is not modified", () => {
  const score = music({ right: "C4 D4 E4" });
  const before = structuredClone(score);
  assignFingering(score);
  expect(score).toEqual(before);
});

test("grace notes get a finger and do not disturb the chord they decorate", () => {
  const score = music({ right: "C4:1 D4+F4:1 E4:1" });
  const grace: ScoreNote = { ...score.notes[1], id: "g", sourceId: "g", midi: 64, grace: true };
  score.notes.splice(1, 0, grace);
  const done = assignFingering(score);
  expect(done.notes.every((note) => note.finger)).toBe(true);
  expect(done.notes[2].finger).toBeLessThan(done.notes[3].finger!);
});

test("a repeated passage has the same fingers every time", () => {
  // Bars A B A C: A is a repeated bar that is approached and left in two different ways.
  const bars = ["C4 D4 E4 F4 G4 A4 B4 C5", "D5 E5 F5 E5 D5 C5 B4 A4", "F3 A3 C4 F4 A4 F4 C4 A3"];
  const written = bars.map((bar) => music({ right: bar }).notes);
  const notes = [0, 1, 0, 2, 0].flatMap((source, bar) =>
    written[source].map((note) => ({
      ...note,
      id: `${source}-${note.sourceId}@${bar}`,
      sourceId: `${source}-${note.sourceId}`,
      onset: note.onset + bar * 4,
      measure: bar,
    })),
  );
  const first = new Map<string, Finger>();
  for (const note of assignFingering(scoreOf(notes)).notes) {
    if (!first.has(note.sourceId)) first.set(note.sourceId, note.finger!);
    expect(note.finger).toBe(first.get(note.sourceId));
  }
});

/** Repeatable random numbers. */
function dice(seed: number) {
  let state = seed;
  return (count: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * count);
  };
}

/** Music a hand can play: chords of up to five notes within an octave, wandering about. */
function randomMusic(seed: number, moments: number): Score {
  const roll = dice(seed);
  const notes: ScoreNote[] = [];
  for (const hand of ["left", "right"] as const) {
    let centre = hand === "left" ? 48 : 72;
    let at = 0;
    for (let i = 0; i < moments; i++) {
      centre = Math.min(96, Math.max(28, centre + roll(9) - 4));
      const size = roll(3) ? 1 : 2 + roll(4);
      const keys = new Set([centre]);
      while (keys.size < size) keys.add(centre + roll(13));
      const duration = [0.25, 0.5, 1, 2][roll(4)];
      for (const midi of keys) {
        const id = `${hand}${i}-${midi}`;
        const printed = roll(12) === 0 && size === 1;
        notes.push({
          id,
          sourceId: id,
          tiedIds: [],
          midi,
          name: "C4",
          onset: at,
          duration: roll(5) ? duration : duration * 2,
          hand,
          velocity: 0.7,
          measure: Math.floor(at / 4),
          ...(printed ? { finger: (1 + roll(5)) as Finger, fingerSource: "score" as const } : {}),
        });
      }
      at += duration;
    }
  }
  return scoreOf(notes.sort((a, b) => a.onset - b.onset || a.midi - b.midi));
}

test("random music: every note fingered, chords in order, printed fingers kept", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const before = randomMusic(seed, 80);
    const after = assignFingering(before);
    after.notes.forEach((note, i) => {
      expect([1, 2, 3, 4, 5]).toContain(note.finger);
      if (before.notes[i].finger) expect(note).toEqual(before.notes[i]);
      const next = after.notes.slice(i + 1).find((other) => other.hand === note.hand);
      if (!next || next.onset !== note.onset) return;
      const rising = (next.finger! - note.finger!) * (note.hand === "right" ? 1 : -1);
      expect(rising, `seed ${seed} at beat ${note.onset}`).toBeGreaterThan(0);
    });
  }
});

test("chords no hand can play still get fingers, low to high", () => {
  const score = assignFingering(
    music({ right: "C4+E4+G4+C5+E5+G5+C6:1 C4+C6:1 D4:1", left: "C2+G2+E3+Bb3:4" }),
  );
  expect(score.notes.every((note) => note.finger)).toBe(true);
  const seven = fingersOf(score, "right").split(" ")[0].split("");
  expect(seven).toEqual(seven.toSorted());
  expect(fingersOf(score, "left")).toMatch(/^5.*1$/);
  expect(handPositions(score).length).toBeGreaterThan(0);
});

test("two voices on the same key share a finger", () => {
  const score = assignFingering(music({ right: ["C4:4", "C4:1 E4:1 G4:1 E4:1"] }));
  expect(score.notes[0].finger).toBe(score.notes[1].finger);
});

test("long pieces are quick", () => {
  const short = randomMusic(7, 800);
  const long = randomMusic(8, 2700);
  expect(short.notes.length).toBeGreaterThan(2900);
  expect(long.notes.length).toBeGreaterThan(9900);
  const time = (score: Score) => {
    const start = performance.now();
    assignFingering(score);
    return performance.now() - start;
  };
  expect(time(short)).toBeLessThan(1000);
  expect(time(long)).toBeLessThan(4000);
});
