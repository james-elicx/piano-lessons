import type { PianoAudio } from "@/lib/audio/piano-audio";
import { ScoreScheduler } from "@/lib/audio/score-scheduler";
import type { NoteInput } from "@/lib/midi/types";
import { PracticeEngine } from "@/lib/practice/engine";
import { Playhead } from "@/lib/practice/playhead";
import { ShownResults } from "@/lib/practice/shown";
import type {
  Gate,
  NoteResult,
  PassSummary,
  PracticeConfig,
  PracticeStatus,
} from "@/lib/practice/types";
import type { HandSelection, Score, ScoreNote } from "@/lib/score/types";

export type KeyState = "right-key" | "wrong-key" | "neutral";

/** What React renders. Changes on notes and status, never per frame. */
export interface SessionView {
  status: PracticeStatus;
  config: PracticeConfig;
  gate: Gate | null;
  countIn: { pulse: number; of: number } | null;
  pressed: ReadonlyMap<number, KeyState>;
  /** Judged notes of the pass played last, oldest first. A loop keeps them until the next key. */
  results: readonly NoteResult[];
  /** The last finished pass, until the next one starts. */
  summary: PassSummary | null;
}

export interface SessionSound {
  metronome: boolean;
  /** Play the other hand while one hand is practised. */
  accompany: boolean;
  /** Sound the learner's MIDI notes too, for keyboards without their own sound. */
  midiSound: boolean;
}

export interface SessionEvents {
  result(result: NoteResult): void;
  gate(notes: ScoreNote[] | null): void;
  /** The results so far are gone. */
  clear(): void;
  /** `shown` is false when the screen still shows an earlier pass, because nobody played this one. */
  pass(summary: PassSummary, shown: boolean): void;
  /** A listen pass ran to the end. `from` is where it started, later than the range after a skip. */
  listened(from: number): void;
}

const other = { left: "right", right: "left" } as const;

/**
 * One practice sitting on one piece. Owns the engine, the playhead and the sound, and is the only
 * place where time moves: `frame` is called from a single requestAnimationFrame loop.
 */
export class PracticeSession {
  readonly playhead = new Playhead();
  view: SessionView;

  private readonly engine: PracticeEngine;
  private readonly scheduler: ScoreScheduler;
  private readonly listeners = new Set<() => void>();
  private readonly held = new Map<number, KeyState>();
  private readonly shown = new ShownResults();
  private frameId = 0;
  private passes = 0;
  /** Everything from here to the playhead has been heard in this pass. */
  private from: number;

  constructor(
    private readonly score: Score,
    config: PracticeConfig,
    private readonly audio: PianoAudio,
    private sound: SessionSound,
    private readonly events: SessionEvents,
    latencyMs: number,
  ) {
    this.engine = new PracticeEngine(score, config, { latencyMs });
    this.scheduler = new ScoreScheduler(score, audio);
    this.from = config.startBeat;
    this.view = {
      status: "idle",
      config,
      gate: this.engine.snapshot.gate,
      countIn: null,
      pressed: new Map(),
      results: [],
      summary: null,
    };
    this.playhead.set(config.startBeat, false);
    this.engine.subscribe((event) => {
      if (event.type === "result") {
        // Results can arrive after their key-down: the engine holds back a key until it knows
        // whether it was wrong or just ahead of the chord.
        const { midi, judgement } = event.result;
        if (this.held.has(midi) && judgement !== "missed")
          this.held.set(midi, judgement === "wrong" ? "wrong-key" : "right-key");
        const added = this.shown.add(event.result);
        const { results } = this.shown;
        this.update({ results, pressed: new Map(this.held) });
        if (added === "new") {
          this.events.clear();
          for (const result of results) this.events.result(result);
        } else if (added) this.events.result(event.result);
      } else if (event.type === "gate") {
        this.update({ gate: event.gate });
        this.events.gate(event.gate?.notes ?? null);
      } else if (event.type === "status") {
        this.update({ status: event.status });
      } else {
        this.events.pass(event.summary, this.shown.shows(event.pass));
        this.update({ summary: event.summary });
      }
    });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getView = () => this.view;

  /** Starts the clock. Returns a function that stops it and silences everything. */
  run() {
    this.events.gate(this.view.gate?.notes ?? null);
    const frame = () => {
      this.frame(performance.now());
      this.frameId = requestAnimationFrame(frame);
    };
    this.frameId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(this.frameId);
      this.engine.stop(performance.now());
      this.scheduler.stop();
      this.audio.stopAll();
    };
  }

  setSound(sound: SessionSound) {
    this.sound = sound;
  }

  setLatency(ms: number) {
    this.engine.setLatency(ms);
  }

  configure(change: Partial<PracticeConfig>) {
    const before = this.view.config;
    this.engine.configure(change, performance.now());
    const config = this.engine.config;
    this.update({ config });
    if (
      config.mode !== before.mode ||
      config.hands !== before.hands ||
      config.startBeat !== before.startBeat ||
      config.endBeat !== before.endBeat
    )
      this.beginPass();
    this.frame(performance.now());
  }

  start() {
    this.beginPass();
    this.engine.start(performance.now());
  }

  /** Space bar: start, pause or carry on, whichever makes sense now. */
  toggle() {
    const { status } = this.view;
    const now = performance.now();
    if (status === "idle" || status === "finished") this.start();
    else if (status === "paused") this.engine.resume(now);
    else this.engine.pause(now);
  }

  pause() {
    const { status } = this.view;
    if (status !== "idle" && status !== "finished") this.engine.pause(performance.now());
  }

  stop() {
    this.engine.stop(performance.now());
    this.beginPass();
  }

  /** Practice starts afresh from `beat`, so earlier marks and mistakes go. */
  seek(beat: number) {
    this.from = beat > this.playhead.beat ? beat : Math.min(this.from, beat);
    this.scheduler.stop();
    this.engine.seek(beat, performance.now());
    this.clearResults();
    this.frame(performance.now());
  }

  /** Move to the next or previous written moment. For reading through slowly without playing. */
  step(beats: readonly number[], direction: 1 | -1) {
    this.pause();
    const at = this.playhead.beat;
    const next =
      direction === 1
        ? beats.find((beat) => beat > at + 0.001)
        : beats.findLast((beat) => beat < at - 0.001);
    if (next !== undefined) this.seek(next);
  }

  input(note: NoteInput) {
    const audible = note.source !== "midi" || this.sound.midiSound;
    if (note.type === "off") {
      this.held.delete(note.midi);
      this.engine.noteOff(note.midi, note.time);
      if (audible) this.audio.noteOff(note.midi);
      this.update({ pressed: new Map(this.held) });
      return;
    }
    if (audible) this.audio.noteOn(note.midi, note.velocity);

    // Hands stay on the piano: playing the note that is waiting starts or resumes the passage.
    const { status, config, gate } = this.view;
    if (config.mode === "wait") {
      if ((status === "idle" || status === "finished") && this.isFirstNote(note.midi)) {
        this.beginPass();
        this.engine.start(note.time);
      } else if (status === "paused" && gate?.notes.some((due) => due.midi === note.midi)) {
        this.engine.resume(note.time);
      }
    }

    this.held.set(note.midi, "neutral");
    this.update({ pressed: new Map(this.held) });
    this.engine.noteOn(note.midi, note.time);
    // The other hand answers this key at once instead of on the next frame.
    this.frame(performance.now());
  }

  releaseAll() {
    this.held.clear();
    this.engine.releaseAll(performance.now());
    this.update({ pressed: new Map() });
  }

  private isFirstNote(midi: number) {
    const { startBeat, endBeat, hands } = this.view.config;
    const inRange = this.score.notes.filter(
      (note) =>
        !note.grace &&
        note.onset >= startBeat - 0.001 &&
        note.onset < endBeat &&
        (hands === "both" || note.hand === hands),
    );
    return inRange.some((note) => note.midi === midi && note.onset < inRange[0].onset + 0.001);
  }

  private beginPass() {
    this.passes = 0;
    this.from = this.view.config.startBeat;
    this.clearResults();
  }

  private clearResults() {
    this.shown.clear();
    this.update({ results: [], summary: null });
    this.events.clear();
  }

  private frame(now: number) {
    const snapshot = this.engine.tick(now);
    const { status, beat } = snapshot;
    const { config } = this.view;
    this.playhead.set(beat, status === "running" || status === "count-in");

    if (snapshot.passes > this.passes) {
      if (config.mode === "listen") this.events.listened(this.from);
      this.from = config.startBeat;
    }
    // It also goes back to 0, when the engine starts over.
    this.passes = snapshot.passes;
    if (
      snapshot.countIn?.pulse !== this.view.countIn?.pulse ||
      snapshot.countIn?.of !== this.view.countIn?.of
    )
      this.update({ countIn: snapshot.countIn });

    this.scheduler.sync({
      now,
      status,
      beat,
      timeAtBeat: (at) => this.engine.timeAtBeat(at, now),
      startBeat: config.startBeat,
      countInTo: snapshot.countIn?.to,
      endBeat: config.endBeat,
      loop: config.loop,
      play: this.playedByApp(config),
      click: this.sound.metronome && config.mode !== "wait",
    });
  }

  private playedByApp({ mode, hands }: PracticeConfig): HandSelection | "none" {
    if (mode === "listen") return hands;
    return this.sound.accompany && hands !== "both" ? other[hands] : "none";
  }

  private update(change: Partial<SessionView>) {
    this.view = { ...this.view, ...change };
    for (const listener of this.listeners) listener();
  }
}
