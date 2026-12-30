import { PracticeEngine } from "@/lib/practice/engine";
import type {
  NoteResult,
  PassSummary,
  PracticeConfig,
  PracticeEvent,
  PracticeSnapshot,
} from "@/lib/practice/types";
import type { Hand, Score, ScoreNote } from "@/lib/score/types";

/** Any start time: nothing may assume the clock begins at 0. */
export const T0 = 50_000;

export interface Key {
  /** ms after the start. */
  at: number;
  midi: number;
  type: "on" | "off";
}

/** A small score from [onset, midi, duration, hand?, grace?] rows, in bars of the given metre. */
export function scoreOf(
  rows: [onset: number, midi: number, duration: number, hand?: Hand, grace?: boolean][],
  options: { bpm?: number; beats?: number; beatType?: number; length?: number } = {},
): Score {
  const { bpm = 60, beats = 4, beatType = 4 } = options;
  const bar = (beats * 4) / beatType;
  const end = options.length ?? Math.max(bar, ...rows.map(([onset, , length]) => onset + length));
  const count = Math.ceil(end / bar - 1e-9);
  const notes = rows
    .map(([onset, midi, duration, hand = "right", grace], i): ScoreNote => ({
      id: `n${i}@1`,
      sourceId: `n${i}`,
      tiedIds: [],
      midi,
      name: "C4",
      onset,
      duration,
      hand,
      velocity: 0.7,
      measure: Math.floor(onset / bar + 1e-9),
      ...(grace ? { grace } : {}),
    }))
    .sort((a, b) => a.onset - b.onset || a.midi - b.midi);
  return {
    version: 1,
    title: "Test",
    composer: "",
    notes,
    measures: Array.from({ length: count }, (_, index) => ({
      index,
      sourceIndex: index,
      sourceId: `m${index}`,
      number: String(index + 1),
      onset: index * bar,
      length: bar,
      pass: 1,
    })),
    tempos: [{ onset: 0, bpm }],
    timeSignatures: [{ onset: 0, beats, beatType }],
    keySignatures: [{ onset: 0, fifths: 0 }],
    length: count * bar,
    warnings: [],
  };
}

export function configFor(score: Score, change: Partial<PracticeConfig> = {}): PracticeConfig {
  return {
    mode: "tempo",
    hands: "both",
    startBeat: 0,
    endBeat: score.length,
    speed: 1,
    loop: false,
    countInPulses: 0,
    ...change,
  };
}

export const press = (at: number, midi: number, hold = 200): Key[] => [
  { at, midi, type: "on" },
  { at: at + hold, midi, type: "off" },
];

export interface Run {
  engine: PracticeEngine;
  events: PracticeEvent[];
  results: NoteResult[];
  passes: PassSummary[];
  frames: (PracticeSnapshot & { at: number })[];
}

/** Starts the engine and feeds it keys and frames in the order in which a browser would. */
export function perform(
  score: Score,
  config: PracticeConfig,
  keys: Key[],
  options: {
    frame?: number;
    until?: number;
    latencyMs?: number;
    /** Deliver keys this late, still carrying their own time. */
    delivery?: number;
    /** Things to do at a time, before any key or frame at that time. */
    actions?: { at: number; run: (engine: PracticeEngine, now: number) => void }[];
  } = {},
): Run {
  const { frame = 16, delivery = 0, latencyMs = 0, actions = [] } = options;
  const engine = new PracticeEngine(score, config, { latencyMs });
  const run: Run = { engine, events: [], results: [], passes: [], frames: [] };
  engine.subscribe((event) => {
    run.events.push(event);
    if (event.type === "result") run.results.push(event.result);
    if (event.type === "pass") run.passes.push(event.summary);
  });
  const until = options.until ?? Math.max(0, ...keys.map((key) => key.at)) + 5000;
  const queue: { at: number; order: number; go: () => void }[] = [
    ...actions.map(({ at, run: act }) => ({
      at,
      order: 0,
      go: () => act(engine, T0 + at),
    })),
    ...keys.map((key) => ({
      at: key.at + delivery,
      order: key.type === "off" ? 1 : 2,
      go: () => {
        if (key.type === "on") engine.noteOn(key.midi, T0 + key.at);
        else engine.noteOff(key.midi, T0 + key.at);
      },
    })),
  ];
  for (let at = frame; at <= until; at += frame)
    queue.push({
      at,
      order: 3,
      go: () => run.frames.push({ ...engine.tick(T0 + at), at }),
    });
  queue.sort((a, b) => a.at - b.at || a.order - b.order);
  engine.start(T0);
  for (const item of queue) item.go();
  return run;
}

/** Keys of someone who plays every note of the score `offset(note)` ms away from its time. */
export function playAll(
  score: Score,
  options: {
    speed?: number;
    lead?: number;
    hold?: number;
    offset?: (note: ScoreNote, index: number) => number;
    only?: (note: ScoreNote) => boolean;
  } = {},
): Key[] {
  const { speed = 1, lead = 0, hold = 0.9, offset = () => 0, only = () => true } = options;
  const msPerBeat = 60_000 / score.tempos[0].bpm / speed;
  return score.notes
    .filter((note) => !note.grace && only(note))
    .flatMap((note, i) => {
      const at = lead + note.onset * msPerBeat + offset(note, i);
      return press(at, note.midi, note.duration * msPerBeat * hold);
    });
}

/** What was judged, without what may differ between frame rates. */
export const verdicts = (run: Run) =>
  run.results.map(
    ({ judgement, midi, deltaMs, beat }) =>
      `${beat.toFixed(3)} ${midi} ${judgement} ${deltaMs === null ? "" : deltaMs.toFixed(3)}`,
  );
