import { expect, test } from "vite-plus/test";
import { ScoreScheduler, type SchedulerInput, type ScoreSink } from "@/lib/audio/score-scheduler";
import { odeToJoy } from "@/lib/dev/fixture";
import { PracticeEngine } from "@/lib/practice/engine";
import type { PracticeConfig } from "@/lib/practice/types";
import { TempoMap } from "@/lib/score/time";
import type { Score, ScoreNote } from "@/lib/score/types";

const FRAME = 1000 / 60;
const LATENCY = 15;
const START = 5000;

interface Sound {
  what: number | "click" | "CLICK";
  at: number;
  durationMs: number;
  askedAt: number;
  cancelled: boolean;
  releasedAt: number | null;
}

const order = ({ what }: Sound) => (typeof what === "number" ? what : 200);

/** The real engine and scheduler, driven frame by frame into a sink that only writes things down. */
function session(
  score: Score,
  config: Partial<PracticeConfig>,
  options: Partial<Pick<SchedulerInput, "play" | "click">> & { latency?: number } = {},
) {
  const latency = options.latency ?? LATENCY;
  let now = START;
  const sounds: Sound[] = [];
  const add = (what: Sound["what"], at: number, durationMs: number) => {
    const sound: Sound = {
      what,
      at,
      durationMs,
      askedAt: now,
      cancelled: false,
      releasedAt: null,
    };
    sounds.push(sound);
    return {
      cancel() {
        if (sound.at - latency <= now) return false;
        sound.cancelled = true;
        return true;
      },
      release() {
        sound.releasedAt ??= now;
      },
    };
  };
  const sink: ScoreSink = {
    outputLatencyMs: latency,
    schedule: ({ midi, at, durationMs }) => add(midi, at, durationMs),
    click: ({ at, accent }) => add(accent ? "CLICK" : "click", at, 0),
  };
  const engine = new PracticeEngine(score, {
    mode: "tempo",
    hands: "right",
    startBeat: 0,
    endBeat: score.length,
    speed: 1,
    loop: false,
    countInPulses: 0,
    ...config,
  });
  const scheduler = new ScoreScheduler(score, sink);
  const controls = { play: options.play ?? "both", click: options.click ?? false };
  const frame = () => {
    const { status, beat, countIn } = engine.tick(now);
    const { startBeat, endBeat, loop } = engine.config;
    scheduler.sync({
      now,
      status,
      beat,
      countInTo: countIn?.to,
      timeAtBeat: (target) => engine.timeAtBeat(target, now),
      startBeat,
      endBeat,
      loop,
      ...controls,
    });
  };
  return {
    engine,
    scheduler,
    controls,
    get now() {
      return now;
    },
    start() {
      engine.start(now);
      frame();
    },
    run(ms: number, step = FRAME) {
      const end = now + ms;
      while (now + step <= end + 1e-6) {
        now += step;
        frame();
      }
    },
    /** A key press between two frames, as MIDI delivers it. */
    press(...keys: number[]) {
      now += 5;
      for (const midi of keys) engine.noteOn(midi, now);
      for (const midi of keys) engine.noteOff(midi, now + 1);
    },
    all: sounds,
    /** What has sounded up to now, chords from the bottom up. */
    get heard() {
      return sounds
        .filter(({ cancelled, at }) => !cancelled && at <= now)
        .sort((a, b) => (Math.abs(a.at - b.at) < 1 ? order(a) - order(b) : a.at - b.at));
    },
  };
}

const { score: ode } = odeToJoy();
const BEAT = 60_000 / 96;

const expected = (notes: ScoreNote[], timeOf: (beat: number) => number) =>
  notes
    .map(({ midi, onset, duration }) => ({
      what: midi,
      at: timeOf(onset),
      durationMs: timeOf(onset + duration) - timeOf(onset),
    }))
    .sort((a, b) => a.at - b.at || a.what - b.what);

function expectHeard(heard: Sound[], wanted: { what: unknown; at: number; durationMs?: number }[]) {
  expect(heard.map(({ what }) => what)).toEqual(wanted.map(({ what }) => what));
  heard.forEach((sound, i) => {
    expect(Math.abs(sound.at - wanted[i].at)).toBeLessThan(1);
    const { durationMs } = wanted[i];
    if (durationMs !== undefined) expect(Math.abs(sound.durationMs - durationMs)).toBeLessThan(1);
  });
}

/** Every key still down at `time` was released then. */
function expectLifted(heard: Sound[], time: number) {
  const ringing = heard.filter(({ at, durationMs }) => at + durationMs > time);
  expect(ringing.length).toBeGreaterThan(0);
  expect(ringing.every(({ releasedAt }) => releasedAt !== null)).toBe(true);
}

test("plays every note of the piece once, on time, and asks for it ahead of time", () => {
  const s = session(ode, { mode: "listen", hands: "both" });
  s.start();
  s.run(33 * BEAT);
  expectHeard(
    s.heard,
    expected(ode.notes, (beat) => START + beat * BEAT),
  );
  expect(s.all.some(({ cancelled }) => cancelled)).toBe(false);
  for (const { at, askedAt } of s.heard) {
    if (at > START) expect(at - askedAt).toBeGreaterThan(90);
    expect(at - askedAt).toBeLessThan(125);
  }
  // The last chord rings out after the piece has finished.
  expect(s.engine.snapshot.status).toBe("finished");
  expect(s.heard.every(({ releasedAt }) => releasedAt === null)).toBe(true);
});

test("follows tempo changes and practice speed, with grace notes", () => {
  const notes = ode.notes.map((note, i) => (i === 6 ? { ...note, grace: true } : note));
  const tempos = [
    { onset: 0, bpm: 96 },
    { onset: 6, bpm: 60 },
  ];
  const score = { ...ode, notes, tempos };
  const map = new TempoMap(tempos);
  const s = session(score, { mode: "listen", speed: 0.5 });
  s.start();
  s.run((map.toSeconds(33) * 1000) / 0.5);
  expectHeard(
    s.heard,
    expected(notes, (beat) => START + (map.toSeconds(beat) * 1000) / 0.5),
  );
});

test("plays only the chosen hand", () => {
  const s = session(ode, {}, { play: "left" });
  s.start();
  s.run(8 * BEAT - 200);
  const left = ode.notes.filter(({ hand, onset }) => hand === "left" && onset < 8);
  expect(s.heard.map(({ what }) => what)).toEqual(left.map(({ midi }) => midi));
});

test("a loop goes round without a gap, a double or a lost first note", () => {
  const s = session(ode, { mode: "listen", startBeat: 4, endBeat: 8, loop: true });
  s.start();
  s.run(12 * BEAT - 200);
  const bar = ode.notes.filter(({ onset }) => onset >= 4 && onset < 8);
  const wanted = [0, 1, 2].flatMap((pass) =>
    expected(bar, (beat) => START + (beat - 4 + pass * 4) * BEAT),
  );
  expectHeard(s.heard, wanted);
  // Also the first notes of the next pass are asked for ahead of time.
  for (const { at, askedAt } of s.heard) if (at > START) expect(at - askedAt).toBeGreaterThan(90);
});

test("changing speed moves what has not sounded yet and repeats nothing", () => {
  const s = session(ode, { mode: "listen" });
  s.start();
  // 60 ms before beat 2, whose notes are already asked for.
  s.run(2 * BEAT - 60);
  const at = s.now;
  s.engine.configure({ speed: 0.5 }, at);
  s.run(3 * BEAT);
  const timeOf = (beat: number) => {
    const old = START + beat * BEAT;
    return old <= at ? old : at + (old - at) * 2;
  };
  const wanted = expected(
    ode.notes.filter(({ onset }) => timeOf(onset) < s.now),
    timeOf,
  );
  expectHeard(
    s.heard,
    wanted.map(({ what, at }) => ({ what, at })),
  );
});

test("pausing takes back what has not sounded, lifts the keys, and resuming loses nothing", () => {
  const s = session(ode, { mode: "listen" });
  s.start();
  s.run(2 * BEAT - 60);
  s.engine.pause(s.now);
  const pausedAt = s.now;
  s.run(3000);
  expect(s.heard.every(({ at }) => at <= pausedAt)).toBe(true);
  expectLifted(s.heard, pausedAt);

  s.engine.resume(s.now);
  const shift = s.now - pausedAt;
  s.run(2 * BEAT);
  const beatTwo = s.heard.filter(({ at }) => at > pausedAt);
  expect(beatTwo.slice(0, 3).map(({ what }) => what)).toEqual([48, 55, 65]);
  expect(Math.abs(beatTwo[0].at - (START + 2 * BEAT + shift))).toBeLessThan(FRAME + 1);
});

test("a seek starts at the new place without replaying what it jumped over", () => {
  for (const [from, to] of [
    [2.5, 16],
    [17.5, 4],
    [2.5, 3],
  ]) {
    const s = session(ode, { mode: "listen" });
    s.start();
    s.run(from * BEAT);
    s.engine.seek(to, s.now);
    s.scheduler.stop();
    const at = s.now;
    s.run(BEAT / 2);
    const after = s.heard.filter((sound) => sound.at >= at - 1);
    const wanted = ode.notes.filter(({ onset }) => onset === to).map(({ midi }) => midi);
    expect(after.map(({ what }) => what)).toEqual(wanted);
  }
});

test("a far seek is noticed even if nobody calls stop", () => {
  const s = session(ode, { mode: "listen" });
  s.start();
  s.run(2 * BEAT - 60);
  s.engine.seek(16, s.now);
  const at = s.now;
  s.run(BEAT / 2);
  const after = s.heard.filter((sound) => sound.at >= at - 1);
  expect(after.map(({ what }) => what)).toEqual([48, 55, 64]);
});

test("stopping silences everything", () => {
  const s = session(ode, { mode: "listen" });
  s.start();
  s.run(2 * BEAT - 60);
  const stoppedAt = s.now;
  s.engine.stop(s.now);
  s.run(1000);
  expect(s.heard.every(({ at }) => at < START + 2 * BEAT)).toBe(true);
  expectLifted(s.heard, stoppedAt);
});

test("a slow first frame does not swallow the first notes", () => {
  const s = session(ode, { mode: "listen" });
  s.engine.start(s.now);
  s.run(200, 200);
  s.run(200);
  expect(s.heard.map(({ what }) => what)).toEqual([48, 55, 64]);
});

test("switching a hand on takes effect at once without replaying the past", () => {
  const s = session(ode, { mode: "listen" }, { play: "right" });
  s.start();
  s.run(2 * BEAT - 60);
  s.controls.play = "both";
  s.run(BEAT);
  expect(s.heard.map(({ what }) => what)).toEqual([64, 64, 48, 55, 65]);

  s.run(BEAT - 60);
  s.controls.play = "none";
  s.run(BEAT);
  expect(s.heard.filter(({ at }) => at > START + 3.5 * BEAT)).toEqual([]);
});

test("count-in clicks lead into the metronome, accents on one", () => {
  const s = session(ode, { mode: "tempo", countInPulses: 4 }, { play: "none", click: true });
  s.start();
  s.run(9 * BEAT - 200);
  const beats = Array.from({ length: 9 }, (_, i) => i);
  expectHeard(
    s.heard,
    beats.map((i) => ({ what: i % 4 ? "click" : "CLICK", at: START + i * BEAT })),
  );
});

test("the count-in sounds without the metronome, also in the middle of a piece", () => {
  const s = session(ode, { startBeat: 8, countInPulses: 4 }, { play: "right" });
  s.start();
  s.run(5 * BEAT - 200);
  expect(s.heard.map(({ what }) => what)).toEqual(["CLICK", "click", "click", "click", 60]);
  expect(Math.abs(s.heard[4].at - (START + 4 * BEAT))).toBeLessThan(1);
});

test("going on after a pause counts in to the paused beat and repeats no note", () => {
  for (const loop of [false, true])
    for (const seek of [null, 1.98, 30]) {
      const s = session(ode, { countInPulses: 4, loop }, { click: true });
      s.start();
      s.run(4 * BEAT + 2.3 * BEAT);
      s.engine.pause(s.now);
      s.run(500);
      if (seek !== null) {
        s.engine.seek(seek, s.now);
        s.scheduler.stop();
        s.run(300);
      }
      const { beat } = s.engine.snapshot;
      const resumed = s.now;
      s.engine.resume(resumed);
      s.run(1.5 * BEAT);
      // Cut off and started again: the first clicks come back, nothing else.
      s.engine.pause(s.now);
      s.run(200);
      const again = s.now;
      s.engine.resume(again);
      s.run(5.6 * BEAT);
      const clicks = (from: number, count: number) =>
        Array.from({ length: count }, (_, i) => from + i * BEAT);
      const heard = s.heard.filter(({ at }) => at >= resumed - 1);
      const music = again + 4 * BEAT;
      const counted = heard.filter(({ at }) => at < music - 1);
      expect(counted.every(({ what }) => typeof what === "string")).toBe(true);
      expect(counted.filter(({ what }) => what === "CLICK")).toHaveLength(1);
      const times = [...clicks(resumed, 2), ...clicks(again, 4)];
      expect(counted).toHaveLength(times.length);
      counted.forEach(({ at }, i) => {
        // The first click can only be asked for on the frame after `resume`.
        const late = i === 0 || i === 2 ? FRAME + 1 : 1;
        expect(Math.abs(at - times[i])).toBeLessThan(late);
      });
      expectHeard(
        heard.filter(({ at, what }) => at >= music - 1 && typeof what === "number"),
        expected(
          ode.notes.filter(({ onset }) => onset >= beat && onset < beat + 1.6),
          (at) => music + (at - beat) * BEAT,
        ),
      );
    }
});

test("in wait mode the other hand sounds with the gate, never before it", () => {
  const s = session(ode, { mode: "wait" }, { play: "left", click: true });
  s.start();
  s.run(2000);
  expect(s.heard).toEqual([]);

  s.press(64);
  const first = s.now;
  s.run(BEAT * 2);
  expect(s.heard.map(({ what }) => what)).toEqual([48, 55, "CLICK"]);
  for (const { at } of s.heard) expect(at - first).toBeLessThan(2 * FRAME);
  expect(Math.abs(s.heard[0].durationMs - 2 * BEAT)).toBeLessThan(1);

  s.press(64);
  s.run(BEAT * 1.5);
  // Held at beat 2 now. Its chord must still be silent.
  expect(s.engine.snapshot.status).toBe("waiting");
  expect(s.heard.slice(3).map(({ what }) => what)).toEqual(["click"]);
  s.press(65);
  const third = s.now;
  s.run(100);
  const released = s.heard.slice(4);
  expect(released.map(({ what }) => what)).toEqual([48, 55, "click"]);
  for (const { at } of released) expect(at - third).toBeLessThan(2 * FRAME);
});

test("playing a gate early brings the other hand along, with the notes in between", () => {
  // The left hand walks in eighths under the melody.
  const walk = ode.notes.flatMap((note): ScoreNote[] =>
    note.hand === "right"
      ? [note]
      : [0, 0.5, 1, 1.5].map((step) => ({
          ...note,
          id: `${note.id}+${step}`,
          onset: note.onset + step,
          duration: 0.5,
        })),
  );
  const score = {
    ...ode,
    notes: walk
      .filter(({ hand, midi }) => hand === "right" || midi < 55)
      .sort((a, b) => a.onset - b.onset || a.midi - b.midi),
  };
  const s = session(score, { mode: "wait" }, { play: "left" });
  s.start();
  s.press(64);
  s.run(BEAT * 0.45);
  s.press(64);
  const early = s.now;
  s.run(BEAT * 0.4);
  // Beats 0, 0.5 and 1: all there, and beat 1 sounds with the learner's key.
  expect(s.heard.map(({ what }) => what)).toEqual([48, 48, 48]);
  expect(s.heard[2].at - early).toBeLessThan(2 * FRAME);
});

test("a wait-mode loop holds the other hand at the first gate of the next pass", () => {
  const s = session(ode, { mode: "wait", startBeat: 0, endBeat: 4, loop: true }, { play: "left" });
  s.start();
  for (const midi of [64, 64, 65, 67]) {
    s.press(midi);
    s.run(BEAT);
  }
  s.run(1000);
  expect(s.engine.snapshot).toMatchObject({ status: "waiting", beat: 0, passes: 1 });
  expect(s.heard.map(({ what }) => what)).toEqual([48, 55, 48, 55]);
  s.press(64);
  s.run(100);
  expect(s.heard).toHaveLength(6);
});

test("looks further ahead for slow outputs such as Bluetooth", () => {
  const s = session(ode, { mode: "listen" }, { latency: 200 });
  s.start();
  s.run(4 * BEAT);
  for (const { at, askedAt } of s.heard) {
    if (at > START + 300) expect(at - askedAt).toBeGreaterThan(220);
  }
});

test("returning to a hidden tab does not blast the notes that went by", () => {
  const s = session(ode, { mode: "listen" });
  s.start();
  s.run(1.5 * BEAT);
  const before = s.heard.length;
  s.run(6 * BEAT, 6 * BEAT);
  expect(s.heard).toHaveLength(before);
  s.run(BEAT);
  expect(s.heard.slice(before).map(({ what }) => what)).toEqual([48, 55, 60]);
});
