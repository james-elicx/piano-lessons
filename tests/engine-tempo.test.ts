import { describe, expect, test } from "vite-plus/test";
import { odeToJoy } from "@/lib/dev/fixture";
import { PracticeEngine } from "@/lib/practice/engine";
import type { PassSummary } from "@/lib/practice/types";
import {
  configFor,
  perform,
  playAll,
  press,
  scoreOf,
  T0,
  verdicts,
  type Key,
} from "./engine-player";

const ode = odeToJoy().score;
const total = ode.notes.length;
const judgements = (run: ReturnType<typeof perform>) => run.results.map((r) => r.judgement);

const four = scoreOf([
  [0, 60, 1],
  [1, 62, 1],
  [2, 64, 1],
  [3, 65, 1],
]);

const summaryOf = (offset: (note: { onset: number }, i: number) => number): PassSummary =>
  perform(ode, configFor(ode), playAll(ode, { offset })).passes[0];

describe("judging", () => {
  test("a perfect player", () => {
    expect(summaryOf(() => 0)).toMatchObject({
      expected: total,
      hit: total,
      missed: 0,
      wrong: 0,
      accuracy: 1,
      timing: 1,
      tendency: "steady",
      weakestMeasure: null,
    });
  });
  test("always early and always late", () => {
    expect(summaryOf((n) => (n.onset ? -110 : 0))).toMatchObject({
      hit: total,
      tendency: "rushing",
    });
    const late = summaryOf(() => 110);
    expect(late).toMatchObject({ hit: total, timing: 0, tendency: "dragging" });
    expect(late.meanDeltaMs).toBeCloseTo(110);
    expect(late.byHand.left.meanDeltaMs).toBeCloseTo(110);
  });
  test("a human spread is steady, a wild one is uneven", () => {
    expect(summaryOf((_, i) => ((i * 7) % 5) * 10 - 20).tendency).toBe("steady");
    expect(summaryOf((_, i) => (i % 2 ? 110 : -110)).tendency).toBe("uneven");
  });
  test("sliding ahead of the beat is rushing even if it averages out", () => {
    const summary = summaryOf((note) => 90 - (note.onset / 32) * 200);
    expect(Math.abs(summary.meanDeltaMs)).toBeLessThan(20);
    expect(summary.tendency).toBe("rushing");
  });
  test("silence is all missed", () => {
    const run = perform(ode, configFor(ode), [], { until: 25_000 });
    expect(run.passes[0]).toMatchObject({ hit: 0, missed: total, accuracy: 0, timing: 0 });
    expect(run.engine.snapshot.status).toBe("finished");
  });
  test("a wrong key instead of a note, and the bar it happened in", () => {
    const keys = playAll(four).map((key) => (key.midi === 64 ? { ...key, midi: 66 } : key));
    const run = perform(four, configFor(four), keys);
    expect(judgements(run)).toEqual(["good", "good", "wrong", "missed", "good"]);
    expect(run.results[2].beat).toBeCloseTo(2);
    expect(run.passes[0]).toMatchObject({ hit: 3, missed: 1, wrong: 1, weakestMeasure: 0 });
    expect(run.passes[0].accuracy).toBeCloseTo(3 / 4.5);
  });
  test("only the practised hand counts and the other one may play along", () => {
    const run = perform(ode, configFor(ode, { hands: "right" }), playAll(ode));
    const right = ode.notes.filter((note) => note.hand === "right").length;
    expect(run.passes[0]).toMatchObject({ expected: right, hit: right, wrong: 0 });
    expect(run.passes[0].byHand.left).toMatchObject({ expected: 0, meanDeltaMs: null });
  });
  test("windows follow the tempo", () => {
    const at = (speed: number, late: number) => {
      const keys = playAll(four, { speed, offset: () => late });
      return perform(four, configFor(four, { speed }), keys).results[0].judgement;
    };
    expect(at(1, 115)).toBe("good");
    expect(at(1.5, 115)).toBe("late");
    expect(at(1, 340)).toBe("late");
    expect(at(1.5, 340)).toBe("missed");
  });
  test("latency is taken off", () => {
    const keys = playAll(ode, { offset: () => 130 });
    expect(perform(ode, configFor(ode), keys, { latencyMs: 130 }).passes[0].timing).toBe(1);
  });
});

describe("repeated notes", () => {
  const repeated = scoreOf(
    Array.from({ length: 16 }, (_, i) => [i / 4, 60, 1 / 4]),
    { bpm: 100 },
  );
  const play = (offset: number, skip = -1) =>
    perform(
      repeated,
      configFor(repeated),
      playAll(repeated, { offset: () => offset, only: (n) => n.onset !== skip, hold: 0.5 }),
    ).passes[0];
  test("steadily early or late players keep every note", () => {
    for (const offset of [-80, -40, 40, 80])
      expect(play(offset)).toMatchObject({ hit: 16, missed: 0, wrong: 0 });
  });
  test("one left out is one missed", () => {
    expect(play(0, 2)).toMatchObject({ hit: 15, missed: 1, wrong: 0, timing: 1 });
  });
});

test("one key for both hands, and a double of it is not wrong", () => {
  const shared = scoreOf([
    [0, 60, 1, "left"],
    [0, 60, 1, "right"],
  ]);
  const run = perform(shared, configFor(shared), [...press(0, 60, 40), ...press(90, 60)]);
  expect(run.passes[0]).toMatchObject({ expected: 2, hit: 2, wrong: 0 });
});

describe("count-in", () => {
  test("counts whole pulses into the first note, also in 6/8 and from a pickup", () => {
    const jig = scoreOf([[2.5, 60, 0.5]], { bpm: 90, beats: 6, beatType: 8, length: 6 });
    const config = configFor(jig, { startBeat: 2.5, countInPulses: 2 });
    // A dotted quarter at 90 quarters a minute lasts a second.
    const run = perform(jig, config, press(2000, 60), { frame: 10 });
    const at = (time: number) => run.frames.find((frame) => frame.at === time)!;
    expect(at(500)).toMatchObject({ status: "count-in", countIn: { pulse: 1, of: 2 } });
    expect(at(500).beat).toBeCloseTo(2.5 - 2.25);
    expect(at(1010).countIn?.pulse).toBe(2);
    expect(at(2000)).toMatchObject({ status: "running", countIn: null });
    expect(run.results[0]).toMatchObject({ judgement: "good", deltaMs: 0 });
  });
  test("coming in too soon is early, noodling before is ignored", () => {
    const run = perform(four, configFor(four, { countInPulses: 4 }), [
      ...press(500, 70),
      ...press(1500, 60),
      ...press(3800, 60),
    ]);
    expect(run.results[0]).toMatchObject({ judgement: "early", deltaMs: -200 });
    expect(run.passes[0].wrong).toBe(0);
  });
  test("wait mode has none", () => {
    const engine = new PracticeEngine(four, configFor(four, { mode: "wait", countInPulses: 4 }));
    engine.start(T0);
    expect(engine.snapshot.status).toBe("waiting");
  });
});

describe("counting in again after a pause", () => {
  const config = configFor(four, { countInPulses: 2 });
  /** Pauses 300 ms after the second note, off the pulse, and goes on 5 s later. */
  const start = 2000;
  const pausedAt = start + 1300;
  const resumedAt = pausedAt + 5000;
  const target = resumedAt + 2000;
  const pauses = [
    { at: pausedAt, run: (engine: PracticeEngine, now: number) => engine.pause(now) },
    { at: resumedAt, run: (engine: PracticeEngine, now: number) => engine.resume(now) },
  ];
  const before = [...press(start, 60), ...press(start + 1000, 62)];

  test("leads up to the paused beat and asks nothing twice", () => {
    const keys = [...before, ...press(target + 700, 64), ...press(target + 1700, 65)];
    const run = perform(four, config, keys, { actions: pauses, frame: 10 });
    const at = (time: number) => run.frames.find((frame) => frame.at === time)!;
    expect(at(pausedAt + 1000).status).toBe("paused");
    expect(at(pausedAt + 1000).beat).toBeCloseTo(1.3);
    expect(at(resumedAt + 10)).toMatchObject({ status: "count-in", countIn: { pulse: 1, of: 2 } });
    expect(at(resumedAt + 10).beat).toBeCloseTo(-0.69);
    expect(at(resumedAt + 10).countIn?.to).toBeCloseTo(1.3);
    expect(at(resumedAt + 1010)).toMatchObject({ countIn: { pulse: 2 }, gate: { beat: 2 } });
    expect(at(target)).toMatchObject({ status: "running", countIn: null });
    expect(at(target).beat).toBeCloseTo(1.3);
    expect(run.results.map((r) => [r.midi, r.judgement, r.deltaMs])).toEqual([
      [60, "good", 0],
      [62, "good", 0],
      [64, "good", 0],
      [65, "good", 0],
    ]);
    expect(run.passes[0]).toMatchObject({ expected: 4, hit: 4, startBeat: 0 });
  });
  test("noodling is ignored, the first note may come early", () => {
    const run = perform(
      four,
      config,
      [
        ...before,
        ...press(resumedAt + 200, 70),
        ...press(resumedAt + 700, 62),
        ...press(target + 400, 64),
        ...press(target + 1700, 65),
      ],
      { actions: pauses },
    );
    expect(run.results.map((r) => r.judgement)).toEqual(["good", "good", "early", "good"]);
    expect(run.passes[0].wrong).toBe(0);
  });
  test("a note that was just due can still be played", () => {
    const engine = new PracticeEngine(four, config);
    engine.start(T0);
    engine.tick(T0 + 500);
    engine.pause(T0 + 1100);
    engine.seek(1, T0 + 1200);
    engine.resume(T0 + 2000);
    for (let ms = 2016; ms < 4100; ms += 16) engine.tick(T0 + ms);
    engine.pause(T0 + 4100);
    expect(engine.snapshot.beat).toBeCloseTo(1.1);
    engine.resume(T0 + 5000);
    for (let ms = 5016; ms < 7000; ms += 16) engine.tick(T0 + ms);
    expect(engine.snapshot.gate?.beat).toBe(1);
    expect(engine.noteOn(62, T0 + 7000)[0]).toMatchObject({ judgement: "good", midi: 62 });
  });
  test("pausing during it goes back to the same beat", () => {
    const engine = new PracticeEngine(four, config);
    engine.seek(2, T0);
    for (const again of [0, 5000, 10_000]) {
      engine.resume(T0 + again);
      expect(engine.snapshot).toMatchObject({ status: "count-in", countIn: { pulse: 1 } });
      engine.tick(T0 + again + 800);
      engine.tick(T0 + again + 1200);
      expect(engine.snapshot.countIn?.pulse).toBe(2);
      engine.pause(T0 + again + 1300);
      expect(engine.snapshot).toMatchObject({ status: "paused", countIn: null });
      expect(engine.snapshot.beat).toBeCloseTo(2);
    }
    expect(engine.timeAtBeat(2, T0 + 12_000)).toBeNull();
  });
  test("works in a later pass of a loop, and timeAtBeat knows what is counted", () => {
    const engine = new PracticeEngine(four, { ...config, loop: true, countInPulses: 4 });
    engine.start(T0);
    for (let ms = 16; ms < 4000 + 4500; ms += 16) engine.tick(T0 + ms);
    engine.pause(T0 + 8500);
    expect(engine.snapshot.beat).toBeCloseTo(0.5);
    engine.resume(T0 + 10_000);
    expect(engine.snapshot).toMatchObject({ status: "count-in", passes: 1 });
    expect(engine.timeAtBeat(-2.5, T0 + 10_000)).toBeCloseTo(T0 + 11_000);
    expect(engine.timeAtBeat(0.5, T0 + 10_000)).toBeCloseTo(T0 + 14_000);
    expect(engine.timeAtBeat(1, T0 + 10_000)).toBeCloseTo(T0 + 14_500);
    for (let ms = 10_016; ms <= 14_000; ms += 16) engine.tick(T0 + ms);
    engine.tick(T0 + 14_000);
    expect(engine.snapshot).toMatchObject({ status: "running", passes: 1 });
    expect(engine.timeAtBeat(0, T0 + 14_000)).toBeCloseTo(T0 + 17_500);
  });
  test("only in tempo mode, and not when jumping while it runs", () => {
    for (const mode of ["wait", "listen"] as const) {
      const engine = new PracticeEngine(four, { ...config, mode });
      engine.seek(1.5, T0);
      engine.resume(T0 + 100);
      expect(engine.snapshot.status).toBe("running");
      expect(engine.snapshot.beat).toBeCloseTo(1.5);
    }
    const engine = new PracticeEngine(four, { ...config, countInPulses: 0 });
    engine.start(T0);
    engine.configure({ countInPulses: 4 }, T0 + 10);
    engine.seek(2, T0 + 20);
    expect(engine.snapshot.status).toBe("running");
  });
});

describe("loops", () => {
  test("results say which pass they belong to", () => {
    const keys = [...twice(0), ...press(7800, 60), ...press(7850, 30)].filter(
      (key) => key.midi !== 60 || key.at < 1000 || key.at > 7000,
    );
    const engine = new PracticeEngine(four, loop);
    const seen: string[] = [];
    engine.subscribe((event) => {
      if (event.type !== "result") return;
      const { midi, judgement, pass } = event.result;
      seen.push(`${midi} ${judgement} ${pass}/${engine.snapshot.passes}`);
    });
    engine.start(T0);
    const ons = keys.filter((key) => key.type === "on").sort((a, b) => a.at - b.at);
    for (let ms = 0; ms < 7900; ms += 10) {
      engine.tick(T0 + ms);
      while (ons.length && ons[0].at < ms + 10) {
        const key = ons.shift()!;
        engine.noteOn(key.midi, T0 + key.at);
      }
    }
    expect(seen).toEqual([
      "60 good 0/0",
      "62 good 0/0",
      "64 good 0/0",
      "65 good 0/0",
      "60 missed 1/1",
      "62 good 1/1",
      "64 good 1/1",
      "65 good 1/1",
      "60 early 2/1",
      "30 wrong 1/1",
    ]);
    engine.start(T0 + 9000);
    expect(engine.noteOn(60, T0 + 9000)[0].pass).toBe(0);
  });
  const twice = (offset: number): Key[] => [
    ...playAll(four, { offset: () => offset }),
    ...playAll(four, { offset: () => 4000 + offset }),
  ];
  const loop = configFor(four, { loop: true, countInPulses: 0 });
  test("are seamless for early and late players", () => {
    for (const offset of [-150, 0, 300]) {
      const keys = twice(offset).filter((key) => key.at > 0 || offset === 0);
      const run = perform(four, loop, keys, { until: 9000 });
      expect(run.passes).toHaveLength(2);
      expect(run.passes[1]).toMatchObject({ hit: 4, missed: 0, wrong: 0 });
    }
  });
  test("the first note of the next pass may come before the last summary", () => {
    const run = perform(four, loop, twice(0).concat(press(7800, 60)), { until: 9000 });
    expect(run.passes[1]).toMatchObject({ hit: 4, wrong: 0 });
    expect(run.results.filter((r) => r.judgement !== "missed").at(-1)).toMatchObject({
      judgement: "early",
      deltaMs: -200,
    });
  });
  test("a one-note loop shorter than the hit window", () => {
    const config = configFor(four, { startBeat: 0, endBeat: 0.25, loop: true });
    const keys = Array.from({ length: 20 }, (_, i) => press(i * 250 + 60, 60, 80)).flat();
    const run = perform(four, config, keys, { until: 5000 });
    const hit = run.passes.reduce((sum, pass) => sum + pass.hit, 0);
    expect(hit).toBeGreaterThanOrEqual(19);
    expect(run.passes.every((pass) => pass.wrong === 0 && pass.missed === 0)).toBe(true);
  });
  test("a note just after the end still counts", () => {
    const score = scoreOf([[3.75, 60, 0.25]]);
    const run = perform(score, configFor(score), press(4050, 60));
    expect(run.passes[0]).toMatchObject({ hit: 1, missed: 0 });
  });
});

describe("transport", () => {
  test("changing speed keeps the place and the judging", () => {
    const keys = [0, 1000, 3000, 5000].flatMap((at, i) => press(at, four.notes[i].midi));
    const run = perform(four, configFor(four), keys, {
      actions: [{ at: 1000, run: (engine, now) => engine.configure({ speed: 0.5 }, now) }],
    });
    expect(run.passes[0]).toMatchObject({ hit: 4, timing: 1, speed: 0.5 });
    expect(run.frames.find((frame) => frame.at >= 2000)!.beat).toBeCloseTo(1.5, 1);
  });
  test("changing hands rewinds and stops, the same value does not", () => {
    const engine = new PracticeEngine(four, configFor(four));
    engine.start(T0);
    engine.tick(T0 + 900);
    engine.configure({ hands: "both" }, T0 + 900);
    expect(engine.snapshot.status).toBe("running");
    engine.configure({ hands: "left" }, T0 + 950);
    expect(engine.snapshot).toMatchObject({ status: "idle", beat: 0, gate: null });
  });
  test("pause and resume", () => {
    const keys = [0, 1000, 7000, 8000].flatMap((at, i) => press(at, four.notes[i].midi));
    const run = perform(four, configFor(four), keys, {
      actions: [
        { at: 1500, run: (engine, now) => engine.pause(now) },
        { at: 6500, run: (engine, now) => engine.resume(now) },
      ],
    });
    expect(run.passes[0]).toMatchObject({ hit: 4, timing: 1 });
  });
  test("a frozen tab pauses instead of missing everything", () => {
    const engine = new PracticeEngine(ode, configFor(ode));
    engine.start(T0);
    engine.tick(T0 + 100);
    const frozen = engine.tick(T0 + 9000);
    expect(frozen.status).toBe("paused");
    expect(frozen.beat).toBeCloseTo(0.16);
    engine.resume(T0 + 9500);
    expect(engine.tick(T0 + 9600).beat).toBeCloseTo(0.32);
  });
  test("a jump while playing only asks for what follows", () => {
    const keys = [0, 600, 1600].flatMap((at, i) => press(at, four.notes[i && i + 1].midi));
    const run = perform(four, configFor(four), keys, {
      actions: [{ at: 600, run: (engine, now) => engine.seek(2, now) }],
    });
    expect(run.passes).toHaveLength(1);
    expect(run.passes[0]).toMatchObject({ startBeat: 2, expected: 2, hit: 2, timing: 1 });
  });
  test("seeking while idle pauses there, stop goes back to the start", () => {
    const engine = new PracticeEngine(four, configFor(four));
    engine.seek(2, T0);
    expect(engine.snapshot).toMatchObject({ status: "paused", gate: { beat: 2 } });
    expect(engine.snapshot.beat).toBeCloseTo(2);
    engine.resume(T0 + 100);
    expect(engine.noteOn(64, T0 + 110)[0]).toMatchObject({ judgement: "good" });
    engine.stop(T0 + 200);
    expect(engine.snapshot).toMatchObject({ status: "idle", beat: 0, passes: 0 });
  });
  test("a listener may restart the engine from inside an event", () => {
    const engine = new PracticeEngine(four, configFor(four));
    const statuses: string[] = [];
    let now = T0;
    engine.subscribe((event) => {
      if (event.type === "pass" && statuses.length < 4) engine.start(now);
      if (event.type === "status") statuses.push(event.status);
    });
    engine.start(now);
    for (; now < T0 + 6000; now += 16) engine.tick(now);
    expect(engine.snapshot.status).toBe("running");
    expect(statuses[0]).toBe("running");
  });
});

describe("listen", () => {
  test("moves, loops and judges nothing", () => {
    const config = configFor(four, { mode: "listen", loop: true });
    const run = perform(four, config, press(500, 61), { until: 9000 });
    expect(run.results).toEqual([]);
    expect(run.passes).toEqual([]);
    expect(run.engine.snapshot).toMatchObject({ status: "running", gate: null, passes: 2 });
    expect(run.engine.snapshot.beat).toBeCloseTo(1, 1);
  });
});

describe("timeAtBeat", () => {
  test("plans ahead, across a count-in and a loop", () => {
    const engine = new PracticeEngine(four, configFor(four, { loop: true, countInPulses: 2 }));
    expect(engine.timeAtBeat(1, T0)).toBeNull();
    engine.start(T0);
    expect(engine.timeAtBeat(-1, T0)).toBeCloseTo(T0 + 1000);
    expect(engine.timeAtBeat(0, T0)).toBeCloseTo(T0 + 2000);
    engine.tick(T0 + 900);
    engine.tick(T0 + 1800);
    engine.tick(T0 + 2700);
    engine.tick(T0 + 3500);
    expect(engine.timeAtBeat(2, T0 + 3500)).toBeCloseTo(T0 + 4000);
    expect(engine.timeAtBeat(1, T0 + 3500)).toBeCloseTo(T0 + 7000);
    engine.pause(T0 + 3500);
    expect(engine.timeAtBeat(2, T0 + 3500)).toBeNull();
  });
  test("ends at a gate in wait mode", () => {
    const engine = new PracticeEngine(four, configFor(four, { mode: "wait" }));
    engine.start(T0);
    expect(engine.timeAtBeat(0.5, T0)).toBeNull();
    engine.noteOn(60, T0 + 100);
    expect(engine.timeAtBeat(0.5, T0 + 100)).toBeCloseTo(T0 + 600);
    expect(engine.timeAtBeat(1, T0 + 100)).toBeCloseTo(T0 + 1100);
    expect(engine.timeAtBeat(1.5, T0 + 100)).toBeNull();
  });
});

test("the frame rate and late delivery change nothing", () => {
  const keys = [
    ...playAll(ode, {
      offset: (_, i) => ((i * 53) % 400) - 200,
      only: (note) => note.onset % 5 !== 3,
    }).map((key) => ({ ...key, at: key.at + 2500 })),
    ...press(4000, 30),
    ...press(9000, 90),
  ].filter((key) => key.at >= 0);
  const config = configFor(ode, { countInPulses: 4 });
  const sorted = (run: ReturnType<typeof perform>) => verdicts(run).sort();
  const expected = perform(ode, config, keys, { frame: 5 });
  expect(new Set(judgements(expected)).size).toBe(5);
  for (const options of [{ frame: 16 }, { frame: 200 }, { frame: 16, delivery: 14 }]) {
    const run = perform(ode, config, keys, options);
    expect(sorted(run)).toEqual(sorted(expected));
    expect(run.passes[0]).toMatchObject({
      accuracy: expected.passes[0].accuracy,
      timing: expected.passes[0].timing,
      tendency: expected.passes[0].tendency,
      weakestMeasure: expected.passes[0].weakestMeasure,
    });
  }
});
