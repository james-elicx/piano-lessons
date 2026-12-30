import type { PianoAudio } from "@/lib/audio/piano-audio";
import type { NoteInput } from "@/lib/midi/types";
import { prettyName } from "@/components/stage/colours";
import { type PieceTune, planRound, type Round, tuneKey } from "@/lib/reading/plan";
import { grow, knownNotes, meet, type Reading, record } from "@/lib/reading/progress";
import {
  giveHelp,
  isOver,
  press,
  resumeRound,
  type RoundState,
  startRound,
} from "@/lib/reading/round";

export const MIDDLE_C = 60;
/** Someone who still looks for the key after this long is glad of a hint. */
const HELP_AFTER_MS = 8000;
/** The key that ended a round must not start the next one. */
const PAUSE_MS = 800;

export interface Outcome {
  /** Notes found at the first key, out of those that were not new. */
  clean: number;
  asked: number;
  /** The usual time for those, in ms. Null without any. */
  usualMs: number | null;
  /** Names of notes learned in this round. */
  learned: string[];
  /** The note that went wrong most, if one did more than once. */
  hard: string | null;
}

export interface ReadingView {
  phase: "ready" | "playing" | "done";
  reading: Reading;
  round: Round | null;
  state: RoundState | null;
  outcome: Outcome | null;
  /** Keys held down, and whether they were right. Null when nothing was asked. */
  pressed: ReadonlyMap<number, boolean | null>;
  /** The note that sounds while a tune is played back. */
  replay: number | null;
}

/** Rounds of notes, from the first key to the last. Owns the clock and the sound; React only draws. */
export class ReadingSession {
  view: ReadingView;
  private readonly listeners = new Set<() => void>();
  private readonly held = new Map<number, boolean | null>();
  private readonly played: string[] = [];
  private tunes: readonly PieceTune[] = [];
  private known: ReadonlySet<string> = new Set();
  private helpTimer = 0;
  private replayStops: (() => void)[] = [];
  private endedAt = -Infinity;

  constructor(
    reading: Reading,
    private readonly audio: PianoAudio,
    private readonly save: (reading: Reading) => void,
    /** Sound the learner's own piano too, for one without a sound of its own. */
    private readonly midiSound: boolean,
  ) {
    this.view = {
      phase: "ready",
      reading,
      round: null,
      state: null,
      outcome: null,
      pressed: new Map(),
      replay: null,
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getView = () => this.view;

  setTunes(tunes: readonly PieceTune[]) {
    this.tunes = tunes;
  }

  setPreferences(change: Partial<Pick<Reading, "source" | "keyNames">>) {
    this.keep({ ...this.view.reading, ...change });
  }

  start = () => {
    if (this.view.phase === "playing") return;
    this.stopReplay();
    const { reading, round: before } = this.view;
    const round = planRound({
      reading,
      tunes: this.tunes,
      played: this.played,
      before: before?.kind ?? null,
      now: Date.now(),
      random: Math.random,
    });
    if (round.kind === "tune") this.played.push(tuneKey(round.tune));
    this.known = new Set(knownNotes(reading).map(({ id }) => id));
    const state = startRound(round.notes, this.hasMet, performance.now());
    this.update({ phase: "playing", round, state, outcome: null });
    this.waitToHelp();
  };

  input(note: NoteInput) {
    const audible = note.source !== "midi" || this.midiSound;
    if (note.type === "off") {
      if (audible) this.audio.noteOff(note.midi);
      this.held.delete(note.midi);
      this.update({ pressed: new Map(this.held) });
      return;
    }
    if (audible) this.audio.noteOn(note.midi, note.velocity);
    const { phase, state } = this.view;
    if (phase === "playing" && state) return this.answer(state, note);
    this.held.set(note.midi, null);
    this.update({ pressed: new Map(this.held) });
    if (note.midi === MIDDLE_C && note.time - this.endedAt > PAUSE_MS) this.start();
  }

  releaseAll = () => {
    for (const midi of this.held.keys()) this.audio.noteOff(midi);
    this.held.clear();
    this.update({ pressed: new Map() });
  };

  /** The learner left the page and is back. */
  resume() {
    const { state, phase } = this.view;
    if (phase !== "playing" || !state) return;
    this.update({ state: resumeRound(state, performance.now()) });
    this.waitToHelp();
  }

  /** Plays the tune of the last round in its own rhythm. */
  replay = () => {
    this.stopReplay();
    const { round } = this.view;
    if (round?.kind !== "tune") return;
    const from = performance.now() + 500;
    round.tune.notes.forEach(({ midi, at, seconds }, i) => {
      const start = from + at * 1000;
      const sound = this.audio.schedule({
        midi,
        at: start,
        durationMs: seconds * 1000,
        velocity: 0.7,
      });
      const show = setTimeout(() => this.update({ replay: i }), start - performance.now());
      this.replayStops.push(() => {
        clearTimeout(show);
        if (!sound.cancel()) sound.release();
      });
    });
    const last = round.tune.notes.at(-1)!;
    const end = setTimeout(
      () => this.update({ replay: null }),
      500 + (last.at + last.seconds) * 1000,
    );
    this.replayStops.push(() => clearTimeout(end));
  };

  dispose() {
    clearTimeout(this.helpTimer);
    this.stopReplay();
    this.audio.stopAll();
  }

  private readonly hasMet = (id: string) => id in this.view.reading.notes;

  private answer(before: RoundState, { midi, time }: NoteInput) {
    const note = before.notes[before.index];
    const state = press(before, midi, this.hasMet, time);
    const right = state.index > before.index;
    this.held.set(midi, right);
    if (right) {
      const { clean, ms, counts } = state.answers[state.answers.length - 1];
      let reading = meet(this.view.reading, note.id, Date.now());
      if (counts) reading = record(reading, note.id, clean ? ms : null, Date.now());
      this.keep(reading);
    }
    this.update({ state, pressed: new Map(this.held) });
    if (isOver(state)) this.finish(state, time);
    // A second wrong key soon after the first is not a reason to hurry the next hint.
    else this.waitToHelp();
  }

  private finish(state: RoundState, time: number) {
    clearTimeout(this.helpTimer);
    this.endedAt = time;
    const asked = state.answers.filter(({ counts }) => counts);
    const clean = asked.filter((answer) => answer.clean);
    const times = clean.map(({ ms }) => ms).sort((a, b) => a - b);
    const slips = new Map<string, number>();
    for (const { id, clean: good } of asked) if (!good) slips.set(id, (slips.get(id) ?? 0) + 1);
    const [hard, count] = [...slips].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    const nameOf = (id: string) => prettyName(id.split(":")[1]);
    const { reading } = this.view;
    this.update({
      phase: "done",
      outcome: {
        clean: clean.length,
        asked: asked.length,
        usualMs: times.length ? times[Math.floor(times.length / 2)] : null,
        learned: knownNotes(reading)
          .filter(({ id }) => !this.known.has(id))
          .map(({ id }) => nameOf(id)),
        hard: hard && count > 1 ? nameOf(hard) : null,
      },
    });
    this.keep(grow(reading));
    this.replay();
  }

  private waitToHelp() {
    clearTimeout(this.helpTimer);
    this.helpTimer = window.setTimeout(() => {
      const { state } = this.view;
      // Nobody is looking while the page is hidden.
      if (!state || document.hidden || state.help === 2) return;
      this.update({ state: giveHelp(state) });
      this.waitToHelp();
    }, HELP_AFTER_MS);
  }

  private stopReplay() {
    for (const stop of this.replayStops.splice(0)) stop();
    if (this.view.replay !== null) this.update({ replay: null });
  }

  private keep(reading: Reading) {
    if (reading === this.view.reading) return;
    this.update({ reading });
    this.save(reading);
  }

  private update(change: Partial<ReadingView>) {
    this.view = { ...this.view, ...change };
    for (const listener of this.listeners) listener();
  }
}
