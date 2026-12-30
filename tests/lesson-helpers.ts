import type { Hand, Score, ScoreNote } from "@/lib/score/types";
import type { MeasureStats, PassSummary } from "@/lib/practice/types";

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function midiOf(name: string) {
  const [, step, sign, octave] = /^([A-G])([#b]?)(\d)$/.exec(name)!;
  return (Number(octave) + 1) * 12 + STEPS[step] + (sign === "#" ? 1 : sign === "b" ? -1 : 0);
}

export interface WrittenBar {
  /** "C4:1 E4+G4:0.5 r:2.5", lengths in quarter beats. */
  right?: string;
  left?: string;
  number?: string;
  sectionStart?: boolean;
}

interface Options {
  beats?: number;
  beatType?: number;
  bpm?: number;
  fifths?: number;
  /** Written bar indexes in playing order. Defaults to once through. */
  order?: number[];
}

/** A performed score from written bars, unrolled in the given order. */
export function scoreOf(written: WrittenBar[], options: Options = {}): Score {
  const { beats = 4, beatType = 4, bpm = 90, fifths = 0 } = options;
  const order = options.order ?? written.map((_, i) => i);
  const notes: ScoreNote[] = [];
  const measures: Score["measures"] = [];
  const passes = new Map<number, number>();
  let onset = 0;

  order.forEach((sourceIndex, index) => {
    const bar = written[sourceIndex];
    const pass = (passes.get(sourceIndex) ?? 0) + 1;
    passes.set(sourceIndex, pass);
    let length = 0;
    for (const hand of ["right", "left"] as Hand[]) {
      let at = 0;
      (bar[hand] ?? "").split(" ").forEach((token, position) => {
        if (!token) return;
        const [names, size] = token.split(":");
        const duration = Number(size);
        const grace = duration === 0;
        if (names !== "r")
          names.split("+").forEach((name, voice) => {
            const sourceId = `b${sourceIndex}${hand[0]}${position}${voice}`;
            notes.push({
              id: `${sourceId}@${pass}`,
              sourceId,
              tiedIds: [],
              midi: midiOf(name),
              name,
              onset: onset + at,
              duration: grace ? 0.1 : duration,
              hand,
              velocity: 0.7,
              measure: index,
              ...(grace ? { grace } : {}),
            });
          });
        at += duration;
      });
      length = Math.max(length, at);
    }
    if (!length) length = (beats * 4) / beatType;
    measures.push({
      index,
      sourceIndex,
      sourceId: `m${sourceIndex}`,
      number: bar.number ?? String(sourceIndex + 1),
      onset,
      length,
      pass,
      sectionStart: index === 0 || bar.sectionStart || sourceIndex !== order[index - 1] + 1,
    });
    onset += length;
  });

  notes.sort((a, b) => a.onset - b.onset || a.midi - b.midi);
  return {
    version: 1,
    title: "Test piece",
    composer: "",
    notes,
    measures,
    tempos: [{ onset: 0, bpm }],
    timeSignatures: [{ onset: 0, beats, beatType }],
    keySignatures: [{ onset: 0, fifths }],
    length: onset,
    warnings: [],
  };
}

export const times = <T>(n: number, make: (i: number) => T) =>
  Array.from({ length: n }, (_, i) => make(i));

/** A simple tune in 4/4 whose bars all differ, with a long note closing every fourth bar. */
export function tune(bars: number, seed = 0): WrittenBar[] {
  const scale = ["C4", "D4", "E4", "F4", "G4", "A4", "B4", "C5"];
  const bass = ["C3", "F3", "G3", "A2", "D3", "E3"];
  return times(bars, (i) => {
    const at = (k: number) => scale[(i * 3 + k * (1 + ((i + seed) % 3)) + seed + (i >> 2)) % 8];
    return {
      right: i % 4 === 3 ? `${at(0)}:1 ${at(1)}:3` : times(4, (k) => `${at(k)}:1`).join(" "),
      left: `${bass[(i + seed + (i >> 2)) % 6]}:2 ${bass[(i * 2 + 1 + seed) % 6]}:2`,
    };
  });
}

/** Alberti bass under running notes in a key with accidentals: clearly harder. */
export function study(bars: number): WrittenBar[] {
  const run = ["C5", "D5", "Eb5", "F#5", "G5", "Ab5", "B5", "C6"];
  return times(bars, (i) => ({
    right: times(16, (k) => `${run[(k * (1 + (i % 3)) + i) % 8]}:0.25`).join(" "),
    left: times(8, (k) => `${["C3", "G3", "Eb3", "G3", "Ab2", "Eb3"][(k + i) % 6]}:0.5`).join(" "),
  }));
}

/** How one bar went. Anything left out was played right and on the beat. */
export interface BarPlay {
  missed?: number;
  wrong?: number;
  deltaMs?: number;
  /** Extra lateness of the left hand. */
  leftLagMs?: number;
  offBeat?: number;
}

type Range = Pick<PassSummary, "mode" | "hands" | "speed" | "startBeat" | "endBeat">;

/** A summary that adds up, as the engine would report it for the given bars. */
export function passOf(
  score: Score,
  { mode, hands, speed, startBeat, endBeat }: Range,
  play: (measure: number) => BarPlay = () => ({}),
): PassSummary {
  const wanted = score.notes.filter(
    (note) =>
      mode !== "listen" &&
      !note.grace &&
      note.onset >= startBeat &&
      note.onset < endBeat &&
      (hands === "both" || note.hand === hands),
  );
  const deltas: { hand: Hand; measure: number; ms: number; good: boolean }[] = [];
  const measures: MeasureStats[] = [];
  for (const { index } of score.measures) {
    const notes = wanted.filter((note) => note.measure === index);
    if (!notes.length) continue;
    const { missed = 0, wrong = 0, deltaMs = 0, leftLagMs = 0, offBeat = 0 } = play(index);
    const hits = notes.slice(missed).map((note, i) => ({
      hand: note.hand,
      measure: index,
      ms: deltaMs + (note.hand === "left" ? leftLagMs : 0),
      good: i >= offBeat,
    }));
    deltas.push(...hits);
    measures.push({
      measure: index,
      expected: notes.length,
      hit: hits.length,
      onTime: hits.filter((hit) => hit.good).length,
      missed,
      wrong,
      meanDeltaMs: mean(hits.map((hit) => hit.ms)),
    });
  }
  const sum = (key: "missed" | "wrong") => measures.reduce((total, bar) => total + bar[key], 0);
  const [missed, wrong] = [sum("missed"), sum("wrong")];
  const average = mean(deltas.map((hit) => hit.ms)) ?? 0;
  const spreadMs = Math.sqrt(mean(deltas.map((hit) => (hit.ms - average) ** 2)) ?? 0);
  const side = (hand: Hand) => {
    const hits = deltas.filter((hit) => hit.hand === hand);
    return {
      expected: wanted.filter((note) => note.hand === hand).length,
      hit: hits.length,
      onTime: hits.filter((hit) => hit.good).length,
      meanDeltaMs: mean(hits.map((hit) => hit.ms)),
    };
  };
  const worst = [...measures].sort((a, b) => b.missed + b.wrong - a.missed - a.wrong)[0];
  return {
    mode,
    hands,
    speed,
    startBeat,
    endBeat,
    expected: wanted.length,
    hit: deltas.length,
    missed,
    wrong,
    accuracy: wanted.length ? deltas.length / (wanted.length + wrong / 2) : 1,
    timing: deltas.length ? deltas.filter((hit) => hit.good).length / deltas.length : 0,
    meanDeltaMs: average,
    spreadMs,
    // While waiting, a change of pace does not show in the deltas: tests that need one say so.
    tendency:
      mode !== "wait" && average <= -20
        ? "rushing"
        : mode !== "wait" && average >= 20
          ? "dragging"
          : spreadMs > 60
            ? "uneven"
            : "steady",
    byHand: { left: side("left"), right: side("right") },
    measures,
    weakestMeasure: worst && worst.missed + worst.wrong > 0 ? worst.measure : null,
  };
}

const mean = (values: number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

export const cleanPass = (score: Score, step: Range) => passOf(score, step);
