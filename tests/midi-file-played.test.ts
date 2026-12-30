// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import { midiToMusicXml } from "@/lib/import/midi";
import { inspect, midiFile, randomFrom, sounding, type Played } from "./midi-file-tools";

type Metre = [number, number];
const METRES: Metre[] = [
  [4, 4],
  [3, 4],
  [2, 4],
  [6, 8],
  [3, 8],
  [12, 8],
  [2, 2],
  [5, 4],
  [7, 8],
];

/** Rhythms that fill one felt beat. */
const CELLS: Record<string, number[][]> = {
  quarter: [
    [1],
    [1],
    [0.5, 0.5],
    [0.5, 0.5],
    [0.25, 0.25, 0.5],
    [0.5, 0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.25, 0.25, 0.25],
    [1 / 3, 1 / 3, 1 / 3],
  ],
  dotted: [[1.5], [1, 0.5], [0.5, 0.5, 0.5], [0.5, 0.25, 0.25, 0.5], [0.75, 0.25, 0.5]],
  eighth: [[0.5], [0.5], [0.25, 0.25]],
};

/** Invents a piece for two hands: a wandering melody with some chords and rests, and a bass. */
function compose(seed: number, bars = 12): { notes: Played[]; metre: Metre } {
  const random = randomFrom(seed);
  const metre = random.pick(METRES);
  const [beats, beatType] = metre;
  const bar = (beats * 4) / beatType;
  const [beat, cells] =
    beatType === 8
      ? beats % 3 === 0
        ? [1.5, CELLS.dotted]
        : [0.5, CELLS.eighth]
      : [1, CELLS.quarter];
  const scale = [0, 2, 4, 5, 7, 9, 11];
  const pitch = (step: number) => 12 * Math.floor(step / 7) + scale[((step % 7) + 7) % 7];
  const notes: Played[] = [];
  for (const [staff, home] of [
    [1, 42],
    [2, 28],
  ]) {
    let step = home;
    for (let at = 0; at < bars * bar - 1e-6; at += beat) {
      let start = at;
      for (const length of random.pick(cells)) {
        step += random.pick([-2, -1, -1, 0, 1, 1, 2]);
        step = Math.min(home + 5, Math.max(home - 5, step));
        const silent = at > 0 && random.next() < 0.06;
        const chord = random.next() < 0.15 ? [step, step + 2] : [step];
        if (!silent) for (const s of chord) notes.push({ start, length, midi: pitch(s), staff });
        start += length;
      }
    }
  }
  return { notes, metre };
}

interface Touch {
  /** Quarter notes per minute as played, and as the file claims. */
  bpm: number;
  fileBpm?: number;
  /** Timing error in seconds, one standard deviation. */
  error: number;
  /** How far the tempo wanders, as a share. */
  drift?: number;
  /** Seconds before the first note. */
  lead?: number;
}

/** Plays written notes the way a person would: a little early or late, not quite legato. */
function perform(notes: Played[], seed: number, touch: Touch): Played[] {
  const { bpm, fileBpm = bpm, error, drift = 0, lead = 0 } = touch;
  const random = randomFrom(seed + 1000);
  const end = Math.max(...notes.map((note) => note.start)) || 1;
  const swell = (beat: number) => (drift * end * Math.sin((beat / end) * 12)) / 12;
  const seconds = (beat: number) => ((beat + swell(beat)) * 60) / bpm + lead;
  // Fingers of one chord move together, and differ by much less than two moments do.
  const moments = new Map<string, number>();
  return notes.map((note) => {
    const key = note.start.toFixed(3);
    if (!moments.has(key)) moments.set(key, random.spread(error));
    const start = seconds(note.start) + moments.get(key)! + random.spread(error / 3);
    const finish = seconds(note.start + note.length * (0.7 + random.next() * 0.33));
    const beats = fileBpm / 60;
    return {
      ...note,
      start: Math.max(0, start * beats),
      length: Math.max(0.04, (finish - start) * beats),
    };
  });
}

const key = (note: Played, shift = 0) => `${Math.round((note.start + shift) * 24)}:${note.midi}`;

/** Share of notes written where they were composed, allowing for a different first barline. */
function recovered(composed: Played[], written: Played[], shifts = [0]): number {
  return Math.max(
    ...shifts.map((shift) => {
      const found = new Set(written.map((note) => key(note, shift)));
      return composed.filter((note) => found.has(key(note))).length / composed.length;
    }),
  );
}

const read = (bytes: ArrayBuffer) => {
  const { musicxml, warnings } = midiToMusicXml(bytes, "played.mid");
  const { notes, problems, doc } = inspect(musicxml);
  return { notes, played: sounding(notes), problems, doc, codes: warnings.map((w) => w.code) };
};
const oneHandPerTrack = (notes: Played[]) => [
  { notes: notes.filter((note) => note.staff === 1) },
  { notes: notes.filter((note) => note.staff === 2) },
];
const seeds = Array.from({ length: 60 }, (_, i) => i + 1);

describe("invented pieces", () => {
  test("come back note for note from an exact file", () => {
    for (const seed of seeds) {
      const { notes, metre } = compose(seed);
      const result = read(midiFile({ bpm: 90, time: metre, tracks: oneHandPerTrack(notes) }));
      expect(result.problems, `seed ${seed}`).toEqual([]);
      const lengths = (list: Played[]) =>
        list.map((n) => `${key(n)}:${Math.round(n.length * 24)}:${n.staff}`).sort();
      expect(lengths(result.played), `seed ${seed}`).toEqual(lengths(notes));
    }
  });

  test("keep nearly all of their rhythm when a person plays them to the click", () => {
    const shares = seeds.map((seed) => {
      const { notes, metre } = compose(seed);
      const played = perform(notes, seed, { bpm: 84, error: 0.014 });
      const result = read(midiFile({ bpm: 84, time: metre, tracks: oneHandPerTrack(played) }));
      expect(result.problems, `seed ${seed}`).toEqual([]);
      expect(result.codes, `seed ${seed}`).toContain("rhythm-estimated");
      return recovered(notes, result.played);
    });
    expect(shares.reduce((a, b) => a + b, 0) / shares.length).toBeGreaterThan(0.97);
    expect(Math.min(...shares)).toBeGreaterThan(0.85);
  });

  test("never end in a crumb of silence when played", () => {
    for (const seed of seeds.slice(0, 20)) {
      const { notes, metre } = compose(seed);
      const played = perform(notes, seed, { bpm: 84, error: 0.01 });
      const result = read(midiFile({ bpm: 84, time: metre, tracks: oneHandPerTrack(played) }));
      const crumbs = result.notes.filter((n) => n.midi === null && !n.hidden && n.length < 0.24);
      expect(crumbs.length / notes.length, `seed ${seed}`).toBeLessThan(0.02);
    }
  });

  test("add up bar by bar even when the input is noise", () => {
    for (const seed of seeds) {
      const random = randomFrom(seed);
      const notes = Array.from({ length: 150 }, () => ({
        start: random.next() * 40,
        length: random.next() ** 3 * 6 + 0.01,
        midi: 21 + Math.floor(random.next() * 88),
        staff: 1,
      }));
      const time = random.pick(METRES);
      // Changes of metre that cut bars and beats short, and upbeats of any size.
      const changes = [random.pick([0.5, 1, 3, 5.25]), random.pick([12, 13.7, 16])].map((at) => ({
        at,
        time: random.pick([...METRES, [3, 16], [1, 8], [3, 2]] as Metre[]),
      }));
      expect(read(midiFile({ bpm: 100, time, tracks: [{ notes }] })).problems).toEqual([]);
      // The same noise on a grid takes the path for notated files.
      const grid = random.pick([4, 3, 8, 6, 12]);
      const snapped = notes.map((note) => ({
        ...note,
        start: Math.round(note.start * grid) / grid,
      }));
      const file = midiFile({ bpm: 100, time, changes, tracks: [{ notes: snapped }] });
      expect(read(file).problems, `seed ${seed}`).toEqual([]);
    }
  });
});

describe("a recording without a click", () => {
  const starter = (id: string) =>
    sounding(inspect(readFileSync(`public/starters/${id}.musicxml`, "utf8")).notes);
  const shifts = Array.from({ length: 33 }, (_, i) => (i - 16) / 2);

  test.each([
    ["ode-to-joy", 92, 4],
    ["canon-in-d", 78, 4],
    ["off-beat-study", 84, 4],
    ["minuet-in-g", 110, 3],
  ])("finds the beat, the bars and the rhythm of %s", (id, bpm, beats) => {
    for (const seed of [1, 2, 3, 4]) {
      const music = starter(id);
      const played = perform(music, seed, {
        bpm,
        fileBpm: 120,
        error: 0.012,
        drift: 0.05,
        lead: 0.4,
      });
      const {
        played: written,
        problems,
        doc,
        codes,
      } = read(midiFile({ tracks: [{ notes: played }] }));
      expect(problems).toEqual([]);
      expect(codes).toContain("rhythm-estimated");
      expect(recovered(music, written, shifts)).toBeGreaterThan(0.93);
      const tempo = Number(doc.querySelector("sound")?.getAttribute("tempo"));
      expect(Math.abs(tempo / bpm - 1)).toBeLessThan(0.08);
      expect(doc.querySelector("time beats")?.textContent).toBe(String(beats));
    }
  });

  test("tells the learner about the tempo it found", () => {
    const played = perform(starter("ode-to-joy"), 5, {
      bpm: 92,
      fileBpm: 120,
      error: 0.01,
      lead: 1,
    });
    const { warnings } = midiToMusicXml(midiFile({ tracks: [{ notes: played }] }), "x.mid");
    const message = warnings.find((w) => w.code === "rhythm-estimated")?.message;
    expect(message).toMatch(/no beat to follow.*about 9\d/);
  });

  test("a rolled chord is written as one chord", () => {
    const roll = (at: number, pitches: number[]) =>
      pitches.map((midi, i) => ({ start: at + i * 0.09, length: 1.8, midi, staff: 1 }));
    const notes = [0, 2, 4, 6, 8, 10].flatMap((at) => roll(at, [60, 64, 67, 72]));
    const { played } = read(midiFile({ bpm: 80, tracks: [{ notes }] }));
    expect(new Set(played.map((note) => note.start)).size).toBe(6);
  });
});

test("ten thousand notes take no more than a couple of seconds", () => {
  const { notes, metre } = compose(7, 1200);
  const many = notes.slice(0, 10_000);
  const exact = midiFile({ bpm: 90, time: metre, tracks: [{ notes: many }] });
  const free = midiFile({
    tracks: [{ notes: perform(many, 1, { bpm: 90, fileBpm: 120, error: 0.012, lead: 0.4 }) }],
  });
  for (const bytes of [exact, free]) {
    const start = performance.now();
    midiToMusicXml(bytes, "long.mid");
    expect(performance.now() - start).toBeLessThan(2500);
  }
});
