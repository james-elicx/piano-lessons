import { describe, expect, test } from "vite-plus/test";
import { odeToJoy } from "@/lib/dev/fixture";
import { coachText, hintFor, wrongKeyText } from "@/lib/reading/hints";
import { LEARNING_ORDER, natural, staffNote, staffStep } from "@/lib/reading/notes";
import { type PieceTune, planRound, readable, ROUND_NOTES, tuneKey } from "@/lib/reading/plan";
import {
  grow,
  inPlay,
  isKnown,
  knownNotes,
  litKeys,
  meet,
  need,
  NEW_READING,
  type Reading,
  readReading,
  record,
} from "@/lib/reading/progress";
import { giveHelp, isOver, press, type RoundState, startRound } from "@/lib/reading/round";
import { LONGEST_TUNE, SHORTEST_TUNE, tunesFrom } from "@/lib/reading/tunes";

const right = (name: string) => staffNote("right", name);
const left = (name: string) => staffNote("left", name);

/** Someone who finds the first `count` notes quickly. */
function reader(count: number, change: Partial<Reading> = {}): Reading {
  let reading: Reading = { ...NEW_READING, introduced: Math.max(5, count), ...change };
  for (const { id } of LEARNING_ORDER.slice(0, count))
    for (let i = 0; i < 3; i++) reading = record(reading, id, 1500, 0);
  return reading;
}
/** The same numbers every time. */
function dice(seed = 7) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}
const odeTunes = (): PieceTune[] =>
  tunesFrom(odeToJoy().score).map((tune) => ({ ...tune, piece: "ode" }));

describe("notes on the staff", () => {
  test("know their key and their place", () => {
    expect(right("C4").midi).toBe(60);
    expect(right("F#5").midi).toBe(78);
    expect(left("Bb2").midi).toBe(46);
    expect(right("Cb4").midi).toBe(59);
    expect(staffStep("G4") - staffStep("C4")).toBe(4);
    // A sharp changes the key, not the line it is written on.
    expect(staffStep("F#4")).toBe(staffStep("F4"));
    expect(natural(right("F#4")).id).toBe("right:F4");
  });

  test("are taught once each, and each white one next to one before it", () => {
    expect(new Set(LEARNING_ORDER.map(({ id }) => id)).size).toBe(LEARNING_ORDER.length);
    LEARNING_ORDER.forEach((note, i) => {
      const before = LEARNING_ORDER.slice(0, i).filter(({ hand }) => hand === note.hand);
      if (!before.length) return expect(note.name).toBe("C4");
      const near = Math.min(
        ...before.map(({ name }) => Math.abs(staffStep(name) - staffStep(note.name))),
      );
      expect(near, note.id).toBeLessThanOrEqual(1);
    });
  });
});

describe("knowing a note", () => {
  const skill = (...recent: (number | null)[]) => ({ recent, at: 0 });
  test("takes three quick tries, and forgives one slip in five", () => {
    expect(isKnown(undefined)).toBe(false);
    expect(isKnown(skill(1000, 1000))).toBe(false);
    expect(isKnown(skill(1000, 2000, 3000))).toBe(true);
    expect(isKnown(skill(1000, null, 1000))).toBe(false);
    expect(isKnown(skill(1000, 1000, 1000, null, 1000))).toBe(true);
    expect(isKnown(skill(1000, null, 1000, null, 1000))).toBe(false);
    expect(isKnown(skill(6000, 7000, 1000))).toBe(false);
  });

  test("lights its key, however it is written", () => {
    let reading = reader(1);
    expect([...litKeys(reading)]).toEqual([60]);
    for (let i = 0; i < 3; i++) reading = record(reading, "right:A#4", 900, 0);
    expect(litKeys(reading).has(70)).toBe(true);
    expect(knownNotes(reading)).toHaveLength(1);
  });

  test("brings in two more, once at most one of the others is hard", () => {
    expect(grow(reader(3)).introduced).toBe(5);
    expect(grow(reader(4)).introduced).toBe(7);
    expect(grow(reader(LEARNING_ORDER.length)).introduced).toBe(LEARNING_ORDER.length);
  });

  test("does not last for ever", () => {
    const reading = reader(1);
    const day = 24 * 60 * 60 * 1000;
    expect(need(reading, right("C4"), 5 * day)).toBeGreaterThan(need(reading, right("C4"), day));
  });

  test("survives storage, and broken storage does no harm", () => {
    const reading = reader(6, { source: "random", keyNames: false });
    expect(readReading(JSON.parse(JSON.stringify(reading)))).toEqual(reading);
    expect(readReading(undefined)).toEqual(NEW_READING);
    expect(
      readReading({ introduced: 900, source: "x", notes: { "up:C4": {}, "left:C4": null } }),
    ).toEqual({ ...NEW_READING, introduced: LEARNING_ORDER.length });
  });
});

describe("tunes from a piece", () => {
  test("are whole bars of one hand, one note at a time", () => {
    const tunes = odeTunes();
    for (const { notes, hand } of tunes) {
      expect(notes.length).toBeGreaterThanOrEqual(SHORTEST_TUNE);
      expect(notes.length).toBeLessThanOrEqual(LONGEST_TUNE);
      expect(notes.every((note) => note.hand === hand)).toBe(true);
    }
    const opening = tunes.find(({ id }) => id === "right:0-3")!;
    expect(opening).toMatchObject({ bars: "bars 1–4", opening: true });
    expect(opening.notes.map(({ name }) => name).join(" ")).toBe(
      "E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4",
    );
    // In its own rhythm: the dotted note is half as long again.
    expect(opening.notes[12].seconds / opening.notes[0].seconds).toBeCloseTo(1.5);
    expect(opening.notes[13].at - opening.notes[12].at).toBeCloseTo(opening.notes[12].seconds);
  });

  test("take the bottom of the left hand's chords", () => {
    const tune = odeTunes().find(({ hand }) => hand === "left")!;
    expect(tune.notes[0].name).toBe("C3");
  });
});

describe("planning a round", () => {
  const plan = (reading: Reading, change: Partial<Parameters<typeof planRound>[0]> = {}) =>
    planRound({
      reading,
      tunes: odeTunes(),
      played: [],
      before: null,
      now: 0,
      random: dice(),
      ...change,
    });

  test("starts with the first five notes, one new one at a time", () => {
    const { kind, notes } = plan(NEW_READING);
    expect(kind).toBe("notes");
    expect(notes).toHaveLength(ROUND_NOTES);
    expect([...new Set(notes.map(({ name }) => name))]).toEqual(["C4", "D4", "E4", "F4", "G4"]);
    notes.forEach((note, i) => expect(note.id).not.toBe(notes[i - 1]?.id));
  });

  test("brings each of them back after its first time", () => {
    for (let seed = 1; seed < 40; seed++) {
      const { notes } = plan(NEW_READING, { random: dice(seed) });
      for (const { id } of inPlay(NEW_READING))
        expect(notes.filter((note) => note.id === id).length, `${seed} ${id}`).toBeGreaterThan(2);
    }
  });

  test("asks more often for what is hard", () => {
    let reading = reader(5);
    for (let i = 0; i < 3; i++) reading = record(reading, "right:F4", null, 0);
    const { notes } = plan({ ...reading, source: "random" });
    const times = (name: string) => notes.filter((note) => note.name === name).length;
    for (const other of ["C4", "D4", "E4", "G4"]) expect(times("F4")).toBeGreaterThan(times(other));
  });

  test("takes turns between tunes and random notes", () => {
    expect(plan(reader(5)).kind).toBe("tune");
    expect(plan(reader(5), { before: "tune" }).kind).toBe("notes");
    expect(plan(reader(5, { source: "random" })).kind).toBe("notes");
    expect(plan(reader(5, { source: "pieces" }), { before: "tune" }).kind).toBe("tune");
    // Nothing started and no favourites yet.
    expect(plan(reader(5, { source: "pieces" }), { tunes: [] }).kind).toBe("notes");
  });

  test("prefers the opening phrase, whole", () => {
    for (let seed = 1; seed < 30; seed++) {
      const round = plan(reader(5), { random: dice(seed) });
      expect(round.kind === "tune" && round.tune.bars).toBe("bars 1–4");
    }
  });

  test("only uses tunes that can be read, and not the same one again", () => {
    const reading = reader(5, { source: "pieces" });
    const tunes = odeTunes();
    expect(tunes.some((tune) => !readable(reading, tune))).toBe(true);
    const played: string[] = [];
    for (let i = 0; i < 4; i++) {
      const round = plan(reading, { played });
      if (round.kind !== "tune") throw new Error("Expected a tune");
      expect(round.tune.hand).toBe("right");
      expect(played).not.toContain(tuneKey(round.tune));
      played.push(tuneKey(round.tune));
    }
  });
});

describe("a round", () => {
  const met = () => true;
  const begin = (names: string, hasMet: (id: string) => boolean = met) =>
    startRound(names.split(" ").map(right), hasMet, 1000);

  test("moves on at the right key and measures how long it took", () => {
    let state = press(begin("C4 E4"), 60, met, 2500);
    expect(state).toMatchObject({ index: 1, shownAt: 2500 });
    expect(state.answers).toEqual([{ id: "right:C4", clean: true, ms: 1500, counts: true }]);
    state = press(state, 64, met, 3000);
    expect(isOver(state)).toBe(true);
    expect(press(state, 64, met, 4000)).toBe(state);
  });

  test("stays at a wrong key and helps more each time", () => {
    let state: RoundState = press(begin("E4 C4"), 62, met, 2000);
    expect(state).toMatchObject({ index: 0, help: 1, wrong: 62 });
    state = press(state, 65, met, 2500);
    expect(state).toMatchObject({ index: 0, help: 2, wrong: 65 });
    state = press(state, 64, met, 3000);
    expect(state).toMatchObject({ index: 1, help: 0, wrong: null });
    expect(state.answers[0].clean).toBe(false);
  });

  test("a note found after waiting for help is not clean", () => {
    expect(press(giveHelp(begin("E4")), 64, met, 9000).answers[0].clean).toBe(false);
  });

  test("a new note comes with its name and counts from the second time on", () => {
    const seen = new Set<string>();
    let state = begin("C4 D4 C4", (id) => seen.has(id));
    expect(state).toMatchObject({ isNew: true, help: 2 });
    state = press(state, 60, () => false, 2000);
    state = press(state, 62, () => false, 3000);
    expect(state).toMatchObject({ isNew: false, help: 0 });
    state = press(state, 60, () => false, 4000);
    expect(state.answers.map(({ counts }) => counts)).toEqual([false, false, true]);
  });

  test("the same note again says nothing about reading", () => {
    let state = press(begin("E4 E4"), 64, met, 2000);
    state = press(state, 64, met, 2100);
    expect(state.answers.map(({ counts }) => counts)).toEqual([true, false]);
  });
});

describe("hints", () => {
  test("count from middle C until something nearer is known", () => {
    expect(hintFor(right("G4"), NEW_READING, false)).toMatchObject({
      text: "Four steps up from middle C.",
      steps: 4,
    });
    expect(hintFor(right("G4"), reader(3), false).text).toBe("Two steps up from E.");
    expect(hintFor(left("B3"), NEW_READING, true).text).toBe(
      "This is B, one step down from middle C.",
    );
  });

  test("say where middle C is for each hand", () => {
    expect(hintFor(right("C4"), NEW_READING, true).text).toContain("just below the staff");
    expect(hintFor(left("C4"), NEW_READING, true).text).toContain("just above the staff");
  });

  test("explain a sharp and a flat", () => {
    expect(hintFor(right("F#4"), reader(5), false).text).toBe(
      "One step up from E. The ♯ means the very next key to the right.",
    );
    expect(hintFor(right("Bb4"), reader(5), true).text).toContain("next key to the left");
  });

  test("say what the wrong key was", () => {
    expect(wrongKeyText(62, right("E4"))).toBe("That was D.");
    expect(wrongKeyText(61, right("E4"))).toBe("That was a black key.");
    expect(wrongKeyText(76, right("E4"))).toBe("Right letter, but too high.");
    expect(wrongKeyText(40, right("E4"))).toBe("Right letter, but 2 octaves too low.");
  });

  test("leave a learner alone until they need one", () => {
    const reading = meet(NEW_READING, "right:E4", 0);
    const state = startRound([right("E4")], () => true, 0);
    expect(coachText(state, reading)).toBe("");
    expect(
      coachText(
        press(state, 62, () => true, 0),
        reading,
      ),
    ).toBe("That was D. Two steps up from middle C.");
  });
});
