import { describe, expect, test } from "vite-plus/test";
import { odeToJoy } from "@/lib/dev/fixture";
import { PracticeEngine } from "@/lib/practice/engine";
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
const wait = (score = ode, change = {}) => configFor(score, { mode: "wait", ...change });
const judgements = (run: ReturnType<typeof perform>) => run.results.map((r) => r.judgement);

/** One quarter note per second: C D E F. */
const four = scoreOf([
  [0, 60, 1],
  [1, 62, 1],
  [2, 64, 1],
  [3, 65, 1],
]);

describe("holding and moving", () => {
  test("holds exactly at each moment until it is played", () => {
    const run = perform(four, wait(four), [...press(1500, 60), ...press(4000, 62)], {
      until: 6000,
    });
    const at = (time: number) => run.frames.find((frame) => frame.at >= time)!;
    expect(at(1400)).toMatchObject({ status: "waiting", beat: 0 });
    expect(at(2000)).toMatchObject({ status: "running" });
    expect(at(2000).beat).toBeCloseTo(0.5, 1);
    expect(at(3900)).toMatchObject({ status: "waiting", beat: 1, gate: { beat: 1 } });
    expect(at(5900)).toMatchObject({ status: "waiting", beat: 2 });
  });

  test("the playhead catches up with an early key smoothly and never moves back", () => {
    const run = perform(four, wait(four), [...press(0, 60), ...press(600, 62)], {
      frame: 5,
      until: 1200,
    });
    const beats = run.frames.map((frame) => frame.beat);
    for (let i = 1; i < beats.length; i++) {
      expect(beats[i]).toBeGreaterThanOrEqual(beats[i - 1]);
      expect(beats[i] - beats[i - 1]).toBeLessThan(0.05);
    }
    // After the glide, time runs on from the moment the key went down.
    expect(run.frames.find((frame) => frame.at === 800)!.beat).toBeCloseTo(1.2, 5);
  });

  test("never moves back with late events, latency or frames out of order", () => {
    const keys = playAll(ode, { offset: (_, i) => ((i * 37) % 90) - 45 });
    const run = perform(ode, wait(), keys, { delivery: 23, latencyMs: 30 });
    const beats = run.frames.map((frame) => frame.beat);
    expect(beats.every((beat, i) => i === 0 || beat >= beats[i - 1])).toBe(true);
    const engine = new PracticeEngine(four, wait(four));
    engine.start(T0);
    engine.noteOn(60, T0);
    const beat = engine.tick(T0 + 500).beat;
    expect(engine.tick(T0 + 480).beat).toBe(beat);
  });

  test("a perfect player gets a perfect pass", () => {
    const { passes, frames } = perform(ode, wait(), playAll(ode));
    expect(passes).toHaveLength(1);
    expect(passes[0]).toMatchObject({
      expected: ode.notes.length,
      hit: ode.notes.length,
      missed: 0,
      wrong: 0,
      accuracy: 1,
      timing: 1,
      tendency: "steady",
      weakestMeasure: null,
    });
    expect(frames.at(-1)).toMatchObject({ status: "finished", beat: 32, gate: null, passes: 1 });
  });

  test("a range that starts inside held notes only asks for notes that start in it", () => {
    const score = scoreOf([
      [0, 48, 4, "left"],
      [0, 60, 1],
      [1, 62, 1],
      [2, 64, 1],
    ]);
    const run = perform(score, wait(score, { startBeat: 1, endBeat: 3 }), [
      ...press(0, 62),
      ...press(1000, 64),
    ]);
    expect(run.passes[0]).toMatchObject({ expected: 2, hit: 2, accuracy: 1 });
  });

  test("a stalled tab in wait mode just finds the playhead waiting", () => {
    const engine = new PracticeEngine(four, wait(four));
    engine.start(T0);
    engine.noteOn(60, T0);
    expect(engine.tick(T0 + 60_000)).toMatchObject({ status: "waiting", beat: 1 });
  });
});

describe("chords", () => {
  const chord = scoreOf([
    [0, 60, 1],
    [0, 64, 1],
    [0, 67, 1],
    [1, 72, 1],
  ]);
  const after = (keys: Key[], until = 3000) =>
    perform(chord, wait(chord), keys, { until }).engine.snapshot.gate;

  test("may be rolled, with keys held", () => {
    expect(after([...press(0, 60, 900), ...press(400, 64, 900), ...press(800, 67)])?.beat).toBe(1);
  });
  test("may be rolled with short touches", () => {
    expect(after([...press(0, 60, 50), ...press(150, 64, 50), ...press(300, 67)])?.beat).toBe(1);
  });
  test("may not be picked out note by note", () => {
    const gate = after([...press(0, 60, 50), ...press(800, 64, 50), ...press(1600, 67, 5000)]);
    expect(gate).toMatchObject({ beat: 0, done: [67] });
  });
  test("can be completed after a failed try, and each note is reported once", () => {
    const run = perform(chord, wait(chord), [
      ...press(0, 60, 50),
      ...press(2000, 60),
      ...press(2010, 64),
      ...press(2020, 67),
    ]);
    expect(run.engine.snapshot.gate?.beat).toBe(1);
    expect(run.results.map((r) => r.midi)).toEqual([60, 64, 67]);
  });
  test("a wrong key is reported once and does not reset the chord", () => {
    const run = perform(chord, wait(chord), [
      ...press(0, 60, 900),
      ...press(20, 61),
      ...press(40, 64, 900),
      ...press(60, 67, 900),
    ]);
    expect(run.engine.snapshot.gate?.beat).toBe(1);
    expect(judgements(run)).toEqual(["good", "wrong", "good", "good"]);
  });
  test("shows which keys are down", () => {
    const engine = new PracticeEngine(chord, wait(chord));
    engine.start(T0);
    expect(engine.snapshot.gate).toMatchObject({ beat: 0, done: [] });
    engine.noteOn(64, T0 + 10);
    expect(engine.snapshot.gate?.done).toEqual([64]);
    const { gate } = engine.snapshot;
    expect(engine.tick(T0 + 20).gate).toBe(gate);
    engine.noteOff(64, T0 + 30);
    expect(engine.tick(T0 + 800).gate?.done).toEqual([]);
  });
  test("losing the device lets go of every key", () => {
    const engine = new PracticeEngine(chord, wait(chord));
    engine.start(T0);
    engine.noteOn(60, T0);
    engine.noteOn(64, T0);
    engine.releaseAll(T0 + 100);
    engine.noteOn(67, T0 + 2000);
    expect(engine.snapshot.gate).toMatchObject({ beat: 0, done: [67] });
  });
  test("one key satisfies both hands", () => {
    const shared = scoreOf([
      [0, 60, 1, "left"],
      [0, 60, 1, "right"],
      [1, 62, 1],
    ]);
    const engine = new PracticeEngine(shared, wait(shared));
    engine.start(T0);
    const results = engine.noteOn(60, T0);
    expect(results.map((r) => r.note?.hand)).toEqual(["left", "right"]);
    expect(engine.snapshot.gate?.beat).toBe(1);
  });
});

describe("repeated notes", () => {
  const repeated = scoreOf([
    [0, 60, 1],
    [1, 60, 1],
    [2, 60, 1],
  ]);
  test("holding the key is not enough", () => {
    const run = perform(repeated, wait(repeated), press(0, 60, 5000));
    expect(run.engine.snapshot).toMatchObject({ status: "waiting", beat: 1 });
  });
  test("a lost note-off never locks a key", () => {
    const keys: Key[] = [0, 1000, 2000].map((at) => ({ at, midi: 60, type: "on" }));
    const run = perform(repeated, wait(repeated), keys);
    expect(run.passes[0]).toMatchObject({ hit: 3, wrong: 0, timing: 1 });
  });
  test("a repeated melody note over a late bass note is kept", () => {
    const score = scoreOf([
      [0, 48, 1, "left"],
      [0, 60, 0.25],
      [0.25, 60, 0.75],
      [1, 62, 1],
    ]);
    // The second C4 arrives, in time, before the late bass.
    const run = perform(score, wait(score), [
      ...press(0, 60, 100),
      ...press(250, 60),
      ...press(300, 48),
    ]);
    expect(run.engine.snapshot.gate?.beat).toBe(1);
    expect(judgements(run)).not.toContain("wrong");
  });
  test("a nervous double does not use up the next note", () => {
    const score = scoreOf([
      [0, 60, 1],
      [1, 62, 1],
      [2, 60, 1],
      [3, 64, 1],
    ]);
    const run = perform(score, wait(score), [
      ...press(0, 60, 60),
      ...press(120, 60, 60),
      ...press(300, 62),
    ]);
    expect(run.engine.snapshot.gate?.beat).toBe(2);
    expect(judgements(run)).not.toContain("wrong");
  });
  test("a trill at full tilt", () => {
    const trill = scoreOf(
      Array.from({ length: 32 }, (_, i) => [i / 8, i % 2 ? 62 : 60, 1 / 8]),
      { bpm: 90 },
    );
    const run = perform(trill, wait(trill), playAll(trill, { hold: 1.3 }));
    expect(run.passes[0]).toMatchObject({ hit: 32, wrong: 0, timing: 1 });
  });
});

describe("fast and overlapping playing", () => {
  const scale = scoreOf(
    [60, 62, 64, 65, 67, 69, 71, 72].map((midi, i) => [i / 4, midi, 1 / 4]),
    { bpm: 120 },
  );
  test("legato overlap is fine", () => {
    const run = perform(scale, wait(scale), playAll(scale, { hold: 1.8 }));
    expect(run.passes[0]).toMatchObject({ hit: 8, wrong: 0, timing: 1 });
  });
  test("swapped fingers are sorted out", () => {
    const keys = [0, 125, 260, 250, 500, 480, 750, 875].flatMap((at, i) =>
      press(at, scale.notes[i].midi, 60),
    );
    const run = perform(scale, wait(scale), keys);
    expect(run.passes[0]).toMatchObject({ hit: 8, wrong: 0 });
  });
  test("two notes ahead of a late one", () => {
    const run = perform(scale, wait(scale), [
      ...press(0, 60),
      ...press(125, 64),
      ...press(200, 65),
      ...press(260, 62),
    ]);
    expect(run.engine.snapshot.gate?.beat).toBe(1);
    expect(judgements(run)).not.toContain("wrong");
  });
  test("skipping a note is a wrong key once it stays skipped", () => {
    const run = perform(scale, wait(scale), [...press(0, 60), ...press(130, 64)]);
    expect(judgements(run)).toEqual(["good", "wrong"]);
    expect(run.engine.snapshot).toMatchObject({ status: "waiting", beat: 0.25 });
  });
});

describe("what is not wrong", () => {
  const score = scoreOf([
    [0, 60, 1],
    [0, 48, 1, "left"],
    [1, 62, 1],
    [1, 50, 1, "left"],
    [1, 63, 0.1, "right", true],
    [12, 80, 1, "left"],
  ]);
  const judged = (midi: number, at = 300) =>
    judgements(
      perform(score, wait(score, { hands: "right", endBeat: 4 }), [
        ...press(0, 60),
        ...press(at, midi),
      ]),
    ).slice(1);

  test("the other hand, ornaments and a late double", () => {
    expect(judged(48)).toEqual([]);
    expect(judged(50)).toEqual([]);
    expect(judged(63)).toEqual([]);
    expect(judged(60)).toEqual([]);
  });
  test("but a wrong octave, a far note of the other hand and an old key are", () => {
    expect(judged(74)).toEqual(["wrong"]);
    expect(judged(80)).toEqual(["wrong"]);
    expect(judged(60, 2500)).toEqual(["wrong"]);
  });
});

describe("timing", () => {
  const quarters = (count: number) =>
    scoreOf(
      Array.from({ length: count }, (_, i) => [i, 60 + (i % 5), 1]),
      { bpm: 66 },
    );
  /** Plays a score with the given time between one moment and the next. */
  const inIntervals = (score: typeof ode, interval: (i: number, beats: number) => number) => {
    let at = 300;
    const keys = score.notes.flatMap((note, i) => {
      if (i) at += interval(i, note.onset - score.notes[i - 1].onset);
      return press(at, note.midi, 100);
    });
    return perform(score, wait(score), keys);
  };
  const offTime = (run: ReturnType<typeof perform>) =>
    run.results.filter((r) => r.judgement !== "good").map((r) => [r.beat, r.judgement]);

  test("the learner sets the pace", () => {
    const at88 = inIntervals(quarters(16), () => 60_000 / 88);
    expect(offTime(at88)).toEqual([]);
    expect(at88.passes[0]).toMatchObject({ timing: 1, tendency: "steady" });
    for (const speed of [0.45, 0.6, 1.5, 2]) {
      const jitter = (_: unknown, i: number) => ((i * 7) % 5) * 10 - 20;
      const [summary] = perform(ode, wait(), playAll(ode, { speed, offset: jitter })).passes;
      expect(summary.timing, `at ${speed}`).toBeGreaterThan(0.95);
      expect(summary.tendency).toBe("steady");
    }
  });
  test("a note out of place is measured from the one before", () => {
    const run = inIntervals(quarters(8), (i) => (i === 5 ? 500 : i === 7 ? 1000 : 700));
    expect(offTime(run)).toEqual([
      [5, "early"],
      [7, "late"],
    ]);
    expect(run.results[5].deltaMs).toBeCloseTo(-200);
  });
  test("a hesitation is late once, wherever it comes", () => {
    for (const where of [1, 2, 3, 4, 9])
      for (const pause of [2500, 8000]) {
        const run = inIntervals(quarters(14), (i) => (i === where ? pause : 700));
        expect(offTime(run), `${pause} at ${where}`).toEqual([[where, "late"]]);
        expect(run.passes[0].tendency).toBe("steady");
      }
  });
  test("searching for a key of an early chord does not spoil the pace", () => {
    const score = scoreOf([
      ...Array.from({ length: 10 }, (_, i): [number, number, number] => [i, 72 + (i % 3), 1]),
      [1, 48, 1, "left"],
    ]);
    // Everything after the second beat waits 1.5 s for the left hand.
    const keys = playAll(score, {
      speed: 0.8,
      hold: 2.5,
      offset: (note) => (note.onset > 1 || note.hand === "left" ? 1500 : 0),
    });
    const run = perform(score, wait(score), keys);
    expect(run.passes).toHaveLength(1);
    expect(offTime(run)).toEqual([[1, "late"]]);
  });
  test("dotted and mixed rhythms played evenly are caught", () => {
    const dotted = scoreOf(
      Array.from({ length: 24 }, (_, i) => {
        const onset = Math.floor(i / 2) * 2 + (i % 2) * 1.5;
        return [onset, 60 + (i % 5), i % 2 ? 0.5 : 1.5];
      }),
      { bpm: 90 },
    );
    const even = inIntervals(dotted, () => 600);
    expect(even.passes[0].timing).toBeLessThan(0.4);
    expect(even.passes[0].tendency).toBe("uneven");
    const right = inIntervals(dotted, (_, beats) => beats * 500);
    expect(right.passes[0]).toMatchObject({ timing: 1, tendency: "steady" });

    // Four quarters, then eight eighths at the same speed.
    const mixed = scoreOf([
      ...Array.from({ length: 4 }, (_, i): [number, number, number] => [i, 60 + i, 1]),
      ...Array.from({ length: 8 }, (_, i): [number, number, number] => [4 + i / 2, 65 + i, 0.5]),
    ]);
    const slow = inIntervals(mixed, () => 800);
    expect(offTime(slow)).toHaveLength(7);
    expect(slow.passes[0].weakestMeasure).toBe(1);
  });
  test("speeding up or slowing down through the pass shows as a tendency", () => {
    const score = quarters(32);
    const wobble = (i: number) => ((i * 7) % 5) * 8 - 16;
    const faster = inIntervals(score, (i) => 900 * (1 - i / 110) + wobble(i));
    expect(faster.passes[0].tendency).toBe("rushing");
    expect(faster.passes[0].timing).toBeGreaterThan(0.8);
    const slower = inIntervals(score, (i) => 700 * (1 + i / 90) + wobble(i));
    expect(slower.passes[0].tendency).toBe("dragging");
    expect(inIntervals(score, (i) => 800 + wobble(i)).passes[0].tendency).toBe("steady");
  });
  test("a gradual change of an eighth of the pace is enough, a steady human is not", () => {
    // Bars 1 to 4 of Ode to Joy, with both hands a little ragged.
    const bars = (change: number, sway: number) => {
      const config = wait(ode, { endBeat: 16, hands: "right" });
      const timeOf = (beat: number) => 640 * (beat + (change / 2) * beat * (beat / 16));
      const keys = ode.notes
        .filter((note) => note.onset < 16 && note.hand === "right")
        .flatMap((note, i) =>
          press(300 + timeOf(note.onset) + (((i * 7) % 5) - 2) * sway, note.midi),
        );
      return perform(ode, config, keys).passes[0].tendency;
    };
    for (const sway of [0, 8, 15]) {
      expect(bars(-0.12, sway), `${sway}`).toBe("rushing");
      expect(bars(-0.23, sway)).toBe("rushing");
      expect(bars(-0.35, sway)).toBe("rushing");
      expect(bars(0.13, sway)).toBe("dragging");
      expect(bars(0.04, sway)).toBe("steady");
      expect(bars(0, sway)).toBe("steady");
    }
  });
  test("after a rolled chord the beat may be its first key or its last", () => {
    const score = scoreOf(
      Array.from({ length: 12 }, (_, i): [number, number, number][] =>
        i % 2 ? [[i, 72, 1]] : [0, 4, 7].map((step) => [i, 48 + step, 1]),
      ).flat(),
    );
    for (const roll of [-60, 60]) {
      const keys = score.notes.flatMap((note) => {
        const place = note.midi === 72 ? 0 : (note.midi - 48) / 4;
        const from = roll < 0 ? -120 : 0;
        return press(300 + note.onset * 700 + from + place * 60, note.midi, 500);
      });
      const run = perform(score, wait(score), keys);
      expect(run.results.filter((r) => r.midi === 72 && r.judgement !== "good")).toEqual([]);
      expect(run.passes[0].tendency).toBe("steady");
    }
  });
  test("each pass of a loop may have its own pace, and the slider does not matter", () => {
    const score = quarters(8);
    let at = 0;
    const keys = [600, 1100].flatMap((interval) =>
      score.notes.flatMap((note) => press((at += interval), note.midi, 100)),
    );
    const run = perform(score, wait(score, { loop: true }), keys, {
      actions: [{ at: 3300, run: (engine, now) => engine.configure({ speed: 0.7 }, now) }],
    });
    expect(run.passes.map((pass) => pass.timing)).toEqual([1, 1]);
  });
  test("one long hesitation is late once and does not colour the rest", () => {
    const keys = playAll(ode, { offset: (note) => (note.onset >= 8 ? 6000 : 0) });
    const [summary] = perform(ode, wait(), keys).passes;
    expect(summary.hit - Math.round(summary.timing * summary.hit)).toBe(3);
    expect(summary.tendency).toBe("steady");
    expect(summary.weakestMeasure).toBe(2);
  });
  test("follows a tempo change", () => {
    const rit = {
      ...four,
      tempos: [
        { onset: 0, bpm: 120 },
        { onset: 2, bpm: 60 },
      ],
    };
    const keys = [0, 500, 1000, 2000].flatMap((at, i) => press(at, four.notes[i].midi));
    expect(perform(rit, wait(rit), keys).passes[0].timing).toBe(1);
  });
  test("a pause does not count as hesitation", () => {
    const run = perform(four, wait(four), [...press(0, 60), ...press(9000, 62)], {
      actions: [
        { at: 500, run: (engine, now) => engine.pause(now) },
        { at: 8000, run: (engine, now) => engine.resume(now) },
      ],
    });
    expect(run.results[1]).toMatchObject({ midi: 62, judgement: "good" });
  });
  test("input latency is taken off", () => {
    const keys = playAll(ode, { offset: () => 120 });
    const run = perform(ode, wait(), keys, { latencyMs: 120 });
    expect(run.passes[0].timing).toBe(1);
  });
});

describe("loops, ranges and seeking", () => {
  test("the next pass can start before the last note has rung out", () => {
    const keys = [
      ...playAll(four),
      ...press(3400, 60),
      ...press(4400, 62),
      ...press(5400, 64),
      ...press(6400, 65),
    ];
    const run = perform(four, wait(four, { loop: true }), keys, { until: 9000 });
    expect(run.passes).toHaveLength(2);
    expect(run.passes[1]).toMatchObject({ hit: 4, wrong: 0, timing: 1 });
    expect(run.engine.snapshot).toMatchObject({ status: "waiting", beat: 0, passes: 2 });
    // The first pass is wrapped up before anything of the second is reported.
    const order = run.events.flatMap((e) =>
      e.type === "pass" || e.type === "result" ? e.type : [],
    );
    expect(order.indexOf("pass")).toBe(4);
    expect(run.results.map((r) => r.pass)).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    // By the time the early first note of the second pass is heard of, the first one is over.
    const engine = new PracticeEngine(four, wait(four, { loop: true }));
    engine.start(T0);
    for (const [i, midi] of [60, 62, 64, 65, 60].entries()) {
      const [result] = engine.noteOn(midi, T0 + i * 800);
      expect(result.pass).toBe(engine.snapshot.passes);
    }
    expect(engine.snapshot.passes).toBe(1);
  });
  test("nothing to play still finishes", () => {
    const empty = perform(four, wait(four, { hands: "left" }), [], { until: 6000 });
    expect(empty.engine.snapshot.status).toBe("finished");
    expect(empty.passes[0]).toMatchObject({ expected: 0, accuracy: 1 });
    for (const loop of [true, false]) {
      const none = perform(four, wait(four, { startBeat: 2, endBeat: 2, loop }), []);
      expect(none.engine.snapshot).toMatchObject({ status: "finished", beat: 2 });
    }
  });
  test("a jump starts the pass afresh from there", () => {
    const run = perform(
      four,
      wait(four),
      [...press(0, 60), ...press(700, 64), ...press(1700, 65)],
      {
        actions: [{ at: 500, run: (engine, now) => engine.seek(2, now) }],
      },
    );
    expect(run.passes[0]).toMatchObject({ startBeat: 2, expected: 2, hit: 2, timing: 1 });
  });
  test("turning the loop off ends after this pass", () => {
    const run = perform(four, wait(four, { loop: true }), playAll(four), {
      actions: [{ at: 1500, run: (engine, now) => engine.configure({ loop: false }, now) }],
    });
    expect(run.engine.snapshot).toMatchObject({ status: "finished", passes: 1 });
  });
});

test("the frame rate and late delivery change nothing", () => {
  const keys = [
    ...playAll(ode, { offset: (_, i) => ((i * 53) % 240) - 90 }),
    ...press(1500, 30),
    ...press(7000, 90),
  ];
  const expected = perform(ode, wait(), keys, { frame: 5 });
  expect(expected.passes).toHaveLength(1);
  for (const options of [{ frame: 16 }, { frame: 200 }, { frame: 16, delivery: 14 }]) {
    const run = perform(ode, wait(), keys, options);
    expect(verdicts(run)).toEqual(verdicts(expected));
    expect(run.passes).toEqual(expected.passes);
  }
});

test("whoever plays every note in the end always finishes", () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = (n: number) => Math.floor(random() * n);
  for (let round = 0; round < 300; round++) {
    const rows: Parameters<typeof scoreOf>[0] = [];
    for (let beat = 0; beat < 8; beat += [0.25, 0.5, 1][pick(3)])
      for (let i = 0; i <= pick(4); i++)
        rows.push([beat, 55 + pick(8), 0.25 + random(), pick(2) ? "left" : "right", pick(9) === 0]);
    const score = scoreOf(rows, { bpm: 60 + pick(100) });
    const hands = (["left", "right", "both"] as const)[pick(3)];
    const engine = new PracticeEngine(score, wait(score, { hands, speed: 0.5 + random() }), {
      latencyMs: pick(40),
    });
    let now = T0;
    engine.start(now);
    const advance = (ms: number) => {
      const end = now + ms;
      while (now < end) engine.tick((now = Math.min(end, now + 1 + pick(60))));
    };
    for (let turn = 0; engine.snapshot.status !== "finished"; turn++) {
      expect(turn).toBeLessThan(400);
      const { gate } = engine.snapshot;
      if (!gate) {
        advance(300);
        continue;
      }
      for (let i = pick(3); i > 0; i--) {
        engine.noteOn(50 + pick(20), now);
        advance(pick(150));
      }
      // Some note-offs never arrive.
      const keys = new Set(gate.notes.map((note) => note.midi));
      for (const midi of keys) {
        engine.noteOn(midi, now);
        advance(pick(60));
      }
      for (const midi of keys) if (pick(4)) engine.noteOff(midi, now);
      advance(pick(600));
    }
    expect(engine.snapshot.passes).toBe(1);
  }
});
