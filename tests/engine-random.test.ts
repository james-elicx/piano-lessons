import { expect, test } from "vite-plus/test";
import type { PracticeEngine } from "@/lib/practice/engine";
import { configFor, perform, press, scoreOf, verdicts } from "./engine-player";

function dice(seed: number) {
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return { next, pick: (n: number) => Math.floor(next() * n) };
}

/** Random music, played badly: jitter, skipped, wrong and doubled keys. */
function chaos(seed: number) {
  const { next, pick } = dice(seed);
  const rows: Parameters<typeof scoreOf>[0] = [];
  for (let beat = 0; beat < 8; beat += [0.25, 0.5, 1][pick(3)])
    for (let i = 0; i <= pick(3); i++)
      rows.push([beat, 55 + pick(8), 0.25 + next(), pick(2) ? "left" : "right", pick(9) === 0]);
  const score = scoreOf(rows, { bpm: 60 + pick(100) });
  const speed = 0.5 + next();
  const msPerBeat = 60_000 / score.tempos[0].bpm / speed;
  const keys = [0, 1].flatMap((pass) =>
    rows.flatMap(([onset, midi]) => {
      if (pick(12) === 0) return [];
      const at = 1000 + (onset + pass * 8) * msPerBeat + next() * 300 - 150;
      const played = pick(12) ? midi : midi + 1;
      const once = press(at, played, 30 + pick(400));
      return pick(15) ? once : [...once, ...press(at + 60 + pick(300), played)];
    }),
  );
  const config = configFor(score, {
    mode: pick(2) ? "wait" : "tempo",
    hands: (["left", "right", "both"] as const)[pick(3)],
    speed,
    loop: pick(2) === 0,
    startBeat: pick(3),
    endBeat: 4 + pick(5),
  });
  return { score, config, keys, latencyMs: pick(60) };
}

test("bad playing is judged the same at any frame rate and with late events", () => {
  for (let seed = 1; seed <= 400; seed++) {
    const { score, config, keys, latencyMs } = chaos(seed);
    const until = Math.max(...keys.map((key) => key.at)) + 3000;
    const play = (options: { frame: number; delivery?: number }) =>
      perform(score, config, keys, { ...options, latencyMs, until });
    const reference = play({ frame: 5 });
    for (const options of [{ frame: 16 }, { frame: 200 }, { frame: 16, delivery: 14 }]) {
      const run = play(options);
      // Only the end of the recording may cut off differently.
      const settled = Math.min(run.passes.length, reference.passes.length);
      expect(Math.abs(run.passes.length - reference.passes.length)).toBeLessThanOrEqual(1);
      expect(run.passes.slice(0, settled), `seed ${seed}`).toEqual(
        reference.passes.slice(0, settled),
      );
      if (config.mode === "wait") expect(verdicts(run)).toEqual(verdicts(reference));
    }
  }
});

test("every pass accounts for every note once, and the playhead only moves on", () => {
  for (let seed = 1000; seed < 1300; seed++) {
    const { score, config, keys, latencyMs } = chaos(seed);
    const { pick, next } = dice(seed);
    const actions = [1, 2, 3].map(() => ({
      at: pick(8000),
      run: (engine: PracticeEngine, now: number) =>
        engine.configure({ speed: 0.25 + next() * 1.25 }, now),
    }));
    const { passes, frames } = perform(score, config, keys, { latencyMs, actions });
    const { hands, startBeat, endBeat } = config;
    const expected = score.notes.filter(
      (note) =>
        !note.grace &&
        note.onset >= startBeat &&
        note.onset < endBeat &&
        (hands === "both" || note.hand === hands),
    ).length;
    for (const pass of passes) {
      expect(pass.expected).toBe(expected);
      expect(pass.hit + pass.missed).toBe(expected);
      if (config.mode === "wait") expect(pass.missed).toBe(0);
      const sum = (key: "expected" | "hit" | "missed" | "wrong") =>
        pass.measures.reduce((all, measure) => all + measure[key], 0);
      for (const key of ["expected", "hit", "missed", "wrong"] as const)
        expect(sum(key)).toBe(pass[key]);
    }
    const length = endBeat - startBeat;
    for (let i = 1; i < frames.length; i++) {
      const moved = frames[i].beat - frames[i - 1].beat;
      const wrapped = config.loop && moved < -length / 2;
      expect(moved >= -1e-6 || wrapped, `seed ${seed}`).toBe(true);
    }
  }
});
