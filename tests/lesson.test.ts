import { describe, expect, test } from "vite-plus/test";
import { odeToJoy } from "@/lib/dev/fixture";
import {
  buildLesson,
  emptyProgress,
  type Lesson,
  lessonProgress,
  type LessonStep,
  nextStep,
  recordPass,
} from "@/lib/lesson";
import { cleanPass, scoreOf, study, times, tune, type WrittenBar } from "./lesson-helpers";

const titles = (lesson: Lesson) => lesson.sections.map((section) => section.title);
const kinds = (steps: LessonStep[]) => steps.map((step) => `${step.kind} ${step.hands}`);

describe("sections", () => {
  test("Ode to Joy is learned in its two phrases", () => {
    expect(titles(buildLesson(odeToJoy().score))).toEqual(["Bars 1–4", "Bars 5–8"]);
  });

  test.each([
    ["easy tune", scoreOf(tune(32))],
    ["odd length", scoreOf(tune(19))],
    ["hard study", scoreOf(study(40), { fifths: -3, bpm: 100 })],
    ["one bar", scoreOf([{ right: "C4:4" }])],
    ["long", scoreOf(tune(200))],
  ])("%s: sections cover every bar once, two to eight at a time", (_, score) => {
    const { sections } = buildLesson(score);
    let next = 0;
    for (const section of sections) {
      expect(section.startMeasure).toBe(next);
      const length = section.endMeasure - section.startMeasure + 1;
      expect(length).toBeLessThanOrEqual(8);
      if (score.measures.length > 1) expect(length).toBeGreaterThanOrEqual(2);
      expect(section.startBeat).toBe(score.measures[section.startMeasure].onset);
      next = section.endMeasure + 1;
    }
    expect(next).toBe(score.measures.length);
    expect(sections.at(-1)!.endBeat).toBe(score.length);
  });

  test("hard music is rated harder and taken in smaller bites than easy music", () => {
    const easy = buildLesson(scoreOf(tune(16))).sections;
    const hard = buildLesson(scoreOf(study(16), { fifths: -3, bpm: 100 })).sections;
    expect(Math.max(...easy.map((s) => s.difficulty))).toBeLessThanOrEqual(2);
    expect(Math.min(...hard.map((s) => s.difficulty))).toBeGreaterThanOrEqual(4);
    expect(hard.length).toBeGreaterThan(easy.length);
  });

  test("a pickup stays with its phrase and is not counted as a bar", () => {
    const waltz: WrittenBar[] = [
      { right: "G4:1", number: "0" },
      ...times(16, (i) => ({
        right:
          i % 4 === 3 ? "C5:3" : `${["E5", "D5", "F5"][i % 3]}:1 C5:1 ${["A4", "B4"][i % 2]}:1`,
        left: `${["C3", "G2", "F2"][(i + (i >> 2)) % 3]}:1 E3+G3:1 E3+G3:1`,
        number: String(i + 1),
      })),
    ];
    const lesson = buildLesson(scoreOf(waltz, { beats: 3, bpm: 110 }));
    expect(titles(lesson)).toEqual(["Bars 1–4", "Bars 5–8", "Bars 9–12", "Bars 13–16"]);
    expect(lesson.sections[0].startBeat).toBe(0);
    expect(lesson.sections[0].endBeat).toBe(13);
  });

  test("a cut avoids a note held over the bar line", () => {
    const bars = times(8, (i) => ({
      right: `${["C4", "E4", "D4", "F4", "G4"][(i * 2) % 5]}:1 E4:1 D4:2`,
    }));
    const score = scoreOf(bars);
    const held = score.notes.filter((note) => note.measure === 3).at(-1)!;
    held.duration = 4;
    for (const { startMeasure } of buildLesson(score).sections) expect(startMeasure).not.toBe(4);
  });

  test("a double bar starts a new section", () => {
    const bars = tune(12);
    bars[6].sectionStart = true;
    expect(buildLesson(scoreOf(bars)).sections.map((s) => s.startMeasure)).toContain(6);
  });
});

describe("repeats", () => {
  test("a repeated section gets one check, even when it is written out with other ornaments", () => {
    const a = tune(8);
    const again = a.map((bar, i) => (i ? bar : { ...bar, right: `B4:0 ${bar.right}` }));
    const score = scoreOf([...a, ...again]);
    for (const note of score.notes) if (note.measure >= 8) note.velocity = 0.3;
    const { sections } = buildLesson(score);
    const repeats = sections.filter((section) => section.startMeasure >= 8);
    expect(repeats.map((section) => section.sameAs)).toEqual(
      sections.filter((section) => section.startMeasure < 8).map((section) => section.id),
    );
    expect(repeats[0].title).toBe("Bars 9–12, repeat");
    expect(kinds(repeats[0].steps)).toEqual(["together both"]);
  });

  test("a repeat sign with two endings names the bars as printed", () => {
    const order = [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 8];
    const lesson = buildLesson(scoreOf(tune(9), { order }));
    expect(titles(lesson)).toEqual([
      "Bars 1–4",
      "Bars 5–8",
      "Bars 1–4, repeat",
      "Bars 5–7 and 9, second time",
    ]);
    expect(lesson.sections[3].sameAs).toBeNull();
    expect(lesson.sections[3].steps[0].instruction).toContain("bar 9");
  });
});

describe("steps", () => {
  test("a first section goes hand by hand, then together, then in time", () => {
    const [first] = buildLesson(odeToJoy().score).sections;
    expect(first.steps.map((step) => step.kind)).toEqual([
      "listen",
      "hand",
      "hand",
      "together",
      "tempo",
      "tempo",
    ]);
    const speeds = first.steps.filter((step) => step.kind === "tempo").map((step) => step.speed);
    expect(speeds).toEqual([0.75, 1]);
  });

  test("ids are unique and the same every time", () => {
    const score = scoreOf([...tune(12), ...study(8), ...tune(12)]);
    const ids = buildLesson(score).steps.map((step) => step.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(buildLesson(structuredClone(score)).steps.map((step) => step.id)).toEqual(ids);
  });

  test("music for one hand never asks for the other", () => {
    const right = buildLesson(scoreOf(tune(8).map(({ right }) => ({ right }))));
    for (const step of right.steps) if (step.mode !== "listen") expect(step.hands).toBe("right");
    expect(right.steps.some((step) => step.kind === "together")).toBe(false);
  });

  test("a solo in the middle is practised with the hand that plays it", () => {
    const bars = tune(16).map((bar, i) => (i >= 4 && i < 8 ? { left: bar.left } : bar));
    const solo = buildLesson(scoreOf(bars)).sections.find((s) => s.startMeasure === 4)!;
    expect(solo.endMeasure).toBe(7);
    expect(solo.steps.find((step) => step.kind === "hand")!.hands).toBe("left");
    expect(solo.steps.some((step) => step.kind === "together")).toBe(false);
  });

  test("the harder hand comes first, and in hard music gets time with the beat", () => {
    const bars = times(4, (i) => ({
      right: `${["C5", "D5"][i % 2]}:2 E5:2`,
      left: times(16, (k) => `${["C3", "E3", "G3", "C4", "Bb2"][(k * 3 + i) % 5]}:0.25`).join(" "),
    }));
    const [section] = buildLesson(scoreOf(bars, { bpm: 110 })).sections;
    expect(section.difficulty).toBeGreaterThanOrEqual(4);
    expect(kinds(section.steps).slice(1, 3)).toEqual(["hand left", "tempo left"]);
  });

  test("an easy 32 bar piece is a sensible amount of work, a repeating one less", () => {
    const plain = buildLesson(scoreOf(tune(32))).steps.length;
    const a = tune(8);
    const aaba = buildLesson(scoreOf([...a, ...a, ...tune(8, 2), ...a])).steps.length;
    expect(plain).toBeGreaterThanOrEqual(25);
    expect(plain).toBeLessThanOrEqual(48);
    expect(aaba).toBeLessThan(plain);
  });

  test("later sections are joined to the one before, and the whole piece ends the lesson", () => {
    const score = scoreOf(tune(16));
    const { sections, steps } = buildLesson(score);
    for (const [i, section] of sections.entries()) {
      const join = section.steps.find((step) => step.kind === "join");
      if (!i) expect(join).toBeUndefined();
      else {
        expect(join!.startBeat).toBeLessThan(section.startBeat);
        expect(join!.endBeat).toBe(section.endBeat);
      }
    }
    expect(steps.slice(-2).map((step) => [step.kind, step.speed])).toEqual([
      ["perform", 0.75],
      ["perform", 1],
    ]);
    expect(steps.at(-1)).toMatchObject({ startBeat: 0, endBeat: score.length });
    expect(steps).toEqual(sections.flatMap((section) => section.steps));
  });

  test("a piece without notes has no lesson", () => {
    expect(buildLesson(scoreOf([{}, {}]))).toEqual({ sections: [], steps: [] });
    expect(buildLesson(scoreOf([]))).toEqual({ sections: [], steps: [] });
  });

  test("tips are true: five fingers, repeated bars, the bar that differs", () => {
    const left = ["C3:2 G3:2", "C3:2 G3:2", "A2:2 F3:2", "C3:2 G3:2"];
    const right = [
      "C4:1 E4:1 G4:1 E4:1",
      "D4:1 F4:1 G4:1 F4:1",
      "E4:1 C4:1 D4:1 E4:1",
      "D4:1 C4:3",
    ];
    const [section] = buildLesson(
      scoreOf(left.map((l, i) => ({ left: l, right: right[i] }))),
    ).sections;
    const text = (hand: string) =>
      section.steps.find((s) => s.kind === "hand" && s.hands === hand)!.instruction;
    expect(text("left")).toContain("change in bar 3");
    expect(text("right")).toContain("under five fingers");
  });
});

describe("progress", () => {
  const { score } = odeToJoy();
  const lesson = buildLesson(score);
  const hand = lesson.steps.find((step) => step.kind === "hand")!;
  const start = emptyProgress("ode");

  test("listening once completes a listen step", () => {
    const listen = lesson.steps[0];
    expect(nextStep(lesson, start)).toBe(listen);
    const after = recordPass(start, listen, cleanPass(score, listen), 5);
    expect(after.steps[listen.id]).toMatchObject({ passed: true, lastPlayedAt: 5 });
    expect(nextStep(lesson, after)).toBe(lesson.steps[1]);
    expect(start.steps).toEqual({});
  });

  test.each([
    ["fewer bars", { endBeat: hand.endBeat - 4 }],
    ["both hands", { hands: "both" as const }],
    ["in another mode", { mode: "tempo" as const }],
    ["too many wrong notes", { accuracy: 0.8 }],
  ])("%s does not pass the step", (_, change) => {
    const after = recordPass(start, hand, { ...cleanPass(score, hand), ...change }, 1);
    expect(after.steps[hand.id].passed).toBe(false);
    expect(after.lastStepId).toBe(hand.id);
  });

  test("speed matters in time, but not while the app waits", () => {
    const timed = lesson.steps.find((step) => step.mode === "tempo")!;
    const passes = (step: typeof hand) => {
      const slow = { ...cleanPass(score, step), speed: step.speed - 0.1 };
      return recordPass(start, step, slow, 1).steps[step.id].passed;
    };
    expect(passes(timed)).toBe(false);
    expect(passes(hand)).toBe(true);
  });

  test("playing faster than asked counts, and a later bad pass takes nothing away", () => {
    const fast = { ...cleanPass(score, hand), speed: 1 };
    const passed = recordPass(start, hand, fast, 1);
    const later = recordPass(passed, hand, { ...fast, accuracy: 0.4 }, 2);
    expect(later.steps[hand.id]).toMatchObject({ passed: true, passes: 1, bestAccuracy: 1 });
  });

  test("a step can ask for two good passes", () => {
    const hard = buildLesson(scoreOf(study(4), { bpm: 100 }));
    const step = hard.steps.find(({ goal }) => goal.passes === 2)!;
    const pass = cleanPass(scoreOf(study(4), { bpm: 100 }), step);
    const once = recordPass(start, step, pass, 1);
    expect(once.steps[step.id].passed).toBe(false);
    expect(recordPass(once, step, pass, 2).steps[step.id].passed).toBe(true);
  });

  test("progress runs from 0 to 1", () => {
    expect(lessonProgress(lesson, start)).toBe(0);
    let progress = start;
    for (const step of lesson.steps)
      progress = recordPass(progress, step, cleanPass(score, step), 1);
    expect(lessonProgress(lesson, progress)).toBe(1);
    expect(nextStep(lesson, progress)).toBeNull();
    expect(lessonProgress({ sections: [], steps: [] }, start)).toBe(0);
  });
});
