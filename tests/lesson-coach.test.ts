import { describe, expect, test } from "vite-plus/test";
import { odeToJoy } from "@/lib/dev/fixture";
import type { PassSummary } from "@/lib/practice/types";
import {
  advise,
  buildLesson,
  emptyProgress,
  type LessonStep,
  type PieceProgress,
  recordPass,
} from "@/lib/lesson";
import { type BarPlay, passOf, scoreOf, tune } from "./lesson-helpers";

const { score } = odeToJoy();
const lesson = buildLesson(score);
const find = (test: (step: LessonStep) => boolean) => lesson.steps.find(test)!;
const together = find((step) => step.kind === "together");
const slow = find((step) => step.kind === "tempo");
const full = find((step) => step.kind === "tempo" && step.speed === 1);
const perform = lesson.steps.at(-1)!;

function coach(
  step: LessonStep,
  play?: (measure: number) => BarPlay,
  change: Partial<PassSummary> = {},
  before: PieceProgress = emptyProgress("ode"),
) {
  const summary = { ...passOf(score, { ...step, ...change }, play), ...change };
  const progress = recordPass(before, step, summary, 1);
  return advise({ summary, step, lesson, progress, score });
}
const types = (advice: { actions: { type: string }[] }) => advice.actions.map(({ type }) => type);

describe("a pass that meets the goal", () => {
  test("clean: says so and moves on", () => {
    const advice = coach(slow);
    expect(advice.passed).toBe(true);
    expect(advice.headline).toBe("Clean pass");
    expect(advice.actions[0]).toEqual({ type: "next-step", stepId: full.id });
  });

  test("the last step finishes the lesson", () => {
    let progress = emptyProgress("ode");
    for (const step of lesson.steps) progress = recordPass(progress, step, passOf(score, step), 1);
    expect(coach(perform, undefined, {}, progress).actions[0]).toEqual({ type: "finished" });
  });

  test("finishing out of order leads back to what was skipped", () => {
    expect(coach(perform).actions[0]).toEqual({ type: "next-step", stepId: lesson.steps[0].id });
  });

  test("one bad bar in a clean pass is worth fixing with the bar before it", () => {
    const advice = coach(perform, (bar) => (bar === 5 ? { missed: 3, wrong: 1 } : {}));
    expect(advice.passed).toBe(true);
    expect(advice.headline).toBe("Good apart from bar 6");
    expect(advice.actions[0]).toEqual({
      type: "focus-bars",
      startBeat: 16,
      endBeat: 24,
      label: "Bars 5–6",
    });
  });

  test("listening leads to playing", () => {
    const advice = coach(lesson.steps[0]);
    expect(advice.passed).toBe(true);
    expect(advice.actions[0]).toEqual({ type: "next-step", stepId: lesson.steps[1].id });
  });
});

describe("rhythm while the app waits", () => {
  const onward = { type: "next-step", stepId: slow.id };

  test("an even pass says so", () => {
    expect(coach(together).detail).toContain("with an even rhythm");
  });

  test.each([
    ["rushing", "sped up"],
    ["dragging", "slowed down"],
  ] as const)("%s is told from the pace, though the average is zero", (tendency, words) => {
    const advice = coach(together, undefined, { tendency });
    expect(advice.passed).toBe(true);
    expect(advice.detail).toContain(words);
    expect(advice.actions[0]).toEqual(onward);
  });

  test("being slightly early on every note means a gentle speeding up", () => {
    const advice = coach(together, () => ({ deltaMs: -45 }));
    expect(advice.headline).toBe("Right notes, speeding up");
  });

  test("one early note after a dotted one is enough to mention it", () => {
    const advice = coach(together, (bar) => (bar === 3 ? { deltaMs: -50, offBeat: 1 } : {}));
    expect(advice.detail).toContain("A note came too soon in bar 4, so hold the dotted note");
  });

  test("a pause names its bar and offers it for practice", () => {
    const advice = coach(together, (bar) => (bar === 1 ? { deltaMs: 90, offBeat: 3 } : {}));
    expect(advice.headline).toBe("Right notes, with a pause");
    expect(advice.detail).toContain("paused in bar 2");
    expect(types(advice)).toEqual(["next-step", "focus-bars", "repeat"]);
  });

  test("a dotted note cut short is named only where there is one", () => {
    const early = (at: number) => (bar: number) => (bar === at ? { deltaMs: -80, offBeat: 3 } : {});
    expect(coach(together, early(3)).detail).toContain("bar 4, so hold the dotted note");
    expect(coach(together, early(1)).detail).not.toContain("dotted");
  });

  test("uneven all through", () => {
    const advice = coach(together, () => ({ offBeat: 4 }), { tendency: "uneven" });
    expect(advice.headline).toBe("Right notes, uneven rhythm");
    expect(advice.detail).toMatch(/Only \d+% of the notes kept an even rhythm/);
  });

  test("wrong notes in one bar do not hide a poor rhythm", () => {
    const advice = coach(together, (bar) => (bar === 2 ? { wrong: 5 } : {}), {
      tendency: "rushing",
    });
    expect(advice.passed).toBe(true);
    expect(advice.detail).toMatch(/slips in bar 3.*sped up/);
  });
});

describe("right notes, wrong time", () => {
  test("rushing: how much and where", () => {
    const advice = coach(full, (bar) => ({ deltaMs: bar === 2 ? -120 : -40, offBeat: 4 }));
    expect(advice.passed).toBe(false);
    expect(advice.headline).toBe("Right notes, rushing");
    expect(advice.detail).toMatch(/about 60 ms early on average, most in bar 3/);
  });

  test("speeding up along the way, though the average looks fine", () => {
    const advice = coach(full, (bar) => ({ deltaMs: [60, 10, -50, -110][bar], offBeat: 4 }), {
      tendency: "rushing",
    });
    expect(advice.detail).toContain("sped up as you went and were about 110 ms early by bar 4");
  });

  test("dragging suggests a slower speed", () => {
    const advice = coach(full, () => ({ deltaMs: 90, offBeat: 5 }));
    expect(advice.headline).toContain("late");
    expect(advice.actions[0]).toEqual({ type: "slower", speed: 0.8 });
  });

  test("one hand behind the other", () => {
    const advice = coach(full, () => ({ leftLagMs: 90, offBeat: 4 }));
    expect(advice.headline).toBe("The left hand is behind");
    expect(advice.detail).toContain("about 90 ms after the right");
    expect(advice.actions[0]).toEqual({ type: "one-hand", hands: "left" });
  });

  test("one loose bar among steady ones", () => {
    const advice = coach({ ...full, goal: { ...full.goal, timing: 0.8 } }, (bar) =>
      bar === 3 ? { offBeat: 7 } : {},
    );
    expect(advice.headline).toBe("The beat slips in bar 4");
    expect(advice.actions[0]).toMatchObject({ type: "focus-bars", label: "Bars 3–4" });
  });

  test("uneven", () => {
    const advice = coach(full, undefined, { timing: 0.4, tendency: "uneven", spreadMs: 88 });
    expect(advice.headline).toBe("Right notes, uneven beat");
    expect(advice.detail).toContain("about 90 ms");
  });
});

describe("wrong notes", () => {
  test("most slips in one bar", () => {
    const advice = coach(together, (bar) => (bar === 2 ? { wrong: 9 } : {}));
    expect(advice.headline).toBe("The trouble is in bar 3");
    expect(advice.actions[0]).toMatchObject({ type: "focus-bars", startBeat: 4, endBeat: 12 });
  });

  test("trouble in the first bar focuses on it and the next", () => {
    const advice = coach(together, (bar) => (bar === 0 ? { wrong: 9 } : {}));
    expect(advice.actions[0]).toMatchObject({ type: "focus-bars", startBeat: 0, endBeat: 8 });
  });

  test("trouble everywhere: one hand while waiting, slower in time", () => {
    const everywhere = () => ({ wrong: 8 });
    expect(types(coach(together, everywhere))[0]).toBe("one-hand");
    expect(types(coach(slow, everywhere))[0]).toBe("slower");
  });

  test("one hand missing its notes", () => {
    const summary = passOf(score, full);
    const advice = coach(full, undefined, {
      hit: 21,
      missed: 10,
      accuracy: 21 / 31,
      byHand: { ...summary.byHand, left: { expected: 16, hit: 6, onTime: 6, meanDeltaMs: 0 } },
      measures: summary.measures.map((bar) => ({ ...bar, missed: 2 })),
    });
    expect(advice.detail).toContain("missed 10 of its 16 notes");
    expect(advice.actions[0]).toEqual({ type: "one-hand", hands: "left" });
  });

  test("stopping halfway says where, not that everything was wrong", () => {
    const advice = coach(perform, (bar) =>
      bar > 4 ? { missed: 99 } : bar === 4 ? { missed: 4 } : {},
    );
    expect(advice.headline).toBe("You stopped in bar 5");
    expect(types(advice)).toEqual(["slower", "focus-bars", "repeat"]);
  });

  test("falling behind until nothing lines up is not blamed on the notes", () => {
    const advice = coach(
      perform,
      (bar) => (bar > 2 ? { missed: 7, wrong: 7 } : { deltaMs: bar * 60 }),
      {
        tendency: "dragging",
      },
    );
    expect(advice.headline).toBe("You fell behind the beat");
    expect(advice.detail).toContain("until bar 4");
  });

  test("a neighbour struck instead of the note is one slip, not two", () => {
    const advice = coach(full, (bar) => (bar === 1 ? { missed: 4, wrong: 4 } : {}));
    expect(advice.detail).toContain("All 4 slips were there");
  });

  test("playing in the wrong octave asks about the starting position", () => {
    const advice = coach(slow, () => ({ missed: 99, wrong: 6 }));
    expect(advice.headline).toBe("No matching notes");
    expect(advice.detail).toContain("bar 1");
  });

  test("nothing played asks about the piano instead of the playing", () => {
    const advice = coach(slow, () => ({ missed: 99 }));
    expect(advice.passed).toBe(false);
    expect(advice.detail).toContain("connected");
  });

  test("too few notes to judge: no bar is blamed", () => {
    const advice = coach(slow, () => ({ wrong: 2 }), { startBeat: 0, endBeat: 1, expected: 3 });
    expect(advice.detail).not.toMatch(/bar|ms/);
  });
});

describe("easier practice than the step", () => {
  test("a clean slow run asks for more speed, up to the step's", () => {
    const advice = coach(full, undefined, { speed: 0.6 });
    expect(advice.passed).toBe(false);
    expect(advice.actions[0]).toEqual({ type: "faster", speed: 0.7 });
    expect(coach(full, undefined, { speed: 0.95 }).actions[0]).toEqual({
      type: "faster",
      speed: 1,
    });
  });

  test("two clean bars or one clean hand lead back to the step", () => {
    const bars = coach(full, undefined, { startBeat: 4, endBeat: 12 });
    expect(bars.passed).toBe(false);
    expect(bars.detail).toContain("Bars 2–3 are secure");
    expect(bars.actions[0]).toEqual({ type: "next-step", stepId: full.id });
    expect(coach(full, undefined, { hands: "left" }).detail).toContain("The left hand is secure");
  });
});

test("a repeated bar is named by which time it is played", () => {
  const twice = scoreOf(tune(8), { order: [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 7] });
  const plan = buildLesson(twice);
  const step = plan.steps.at(-1)!;
  const summary = passOf(twice, step, (bar) => (bar === 10 ? { wrong: 30 } : {}));
  const progress = recordPass(emptyProgress("x"), step, summary, 1);
  const advice = advise({ summary, step, lesson: plan, progress, score: twice });
  expect(advice.headline).toBe("The trouble is in bar 3 the second time");
});

test("advice is always usable, whatever the numbers say", () => {
  // A fixed pseudo-random walk over odd passes, checked against what must never be offered.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 3000; i++) {
    const step = lesson.steps[Math.floor(random() * lesson.steps.length)];
    const change: Partial<PassSummary> = {};
    if (random() < 0.3) change.speed = 0.25 + Math.round(random() * 25) / 20;
    if (random() < 0.3) {
      change.startBeat = Math.floor(random() * 6) * 4;
      change.endBeat = change.startBeat + 4 + Math.floor(random() * 2) * 4;
    }
    const range = { ...step, ...change };
    const messy = random();
    const summary = passOf(score, range, () => ({
      missed: random() < messy ? Math.floor(random() * 4) : 0,
      wrong: random() < messy ? Math.floor(random() * 5) : 0,
      deltaMs: (random() - 0.5) * 400,
      leftLagMs: (random() - 0.5) * 100,
      offBeat: Math.floor(random() * 8 * messy),
    }));
    const progress = recordPass(emptyProgress("ode"), step, summary, 1);
    const advice = advise({ summary, step, lesson, progress, score });
    expect(advice.actions.length).toBeGreaterThan(0);
    expect(advice.headline + advice.detail).not.toMatch(/!|NaN|undefined|null|—/);
    if (advice.passed) expect(advice.headline).not.toMatch(/trouble|wrong/i);
    if (summary.mode === "wait") {
      expect(advice.headline + advice.detail).not.toMatch(/\bbeat\b|click|\d ms/);
      expect(types(advice)).not.toContain("slower");
    }
    for (const action of advice.actions) {
      if (action.type === "slower") {
        expect(action.speed).toBeGreaterThanOrEqual(0.25);
        expect(action.speed).toBeLessThan(summary.speed);
      }
      if (action.type === "faster") {
        expect(action.speed).toBeGreaterThan(summary.speed);
        expect(action.speed).toBeLessThanOrEqual(step.speed);
      }
      if (action.type === "one-hand") expect(summary.hands).toBe("both");
      if (action.type === "focus-bars") {
        expect(action.startBeat).toBeGreaterThanOrEqual(summary.startBeat);
        expect(action.endBeat).toBeLessThanOrEqual(summary.endBeat);
        expect(action.endBeat - action.startBeat).toBeLessThan(summary.endBeat - summary.startBeat);
      }
    }
  }
});
