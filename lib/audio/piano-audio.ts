import { AudioClock, reportedLatencyMs } from "./clock";
import { SampleBank, type LoadProgress } from "./samples";
import type { Scheduled, ScoreSink } from "./score-scheduler";
import { Voices, type Voice } from "./voices";

/** While the output is asleep, sounds wait for it this long. Later they would only be confusing. */
const WAIT_MS = 200;
/** A running context whose clock stands still this long is dead, for example after sleep. */
const STALL_MS = 1000;
/** What the learner can do that makes a browser willing to play again. */
const WAKING_EVENTS = ["pointerdown", "keydown"] as const;
/** A string struck again while it rings: the old sound gives way to the new one. */
const RESTRIKE_SECONDS = 0.15;
const DEFAULT_VOLUME = 0.9;
const DEFAULT_CLICK_VOLUME = 0.8;

export interface AudioState extends LoadProgress {
  /** False until `unlock`, and while the system has interrupted the sound. */
  running: boolean;
}

interface HeldKey {
  /** Null while the output is still waking up. */
  voice: Voice | null;
  /** The key is up. If the entry is still there, the pedal holds the note. */
  up: boolean;
}

interface Output {
  context: AudioContext;
  voices: Voices;
  clock: AudioClock;
}

/** The sampled piano and the metronome. Create it in the browser only, one per app. */
export class PianoAudio implements ScoreSink {
  private current: AudioState = {
    ready: false,
    loaded: 0,
    total: 0,
    failed: false,
    running: false,
  };
  private readonly listeners = new Set<() => void>();
  private readonly bank = new SampleBank(undefined, () => this.publish());

  private output: Output | null = null;
  private unlocked = false;
  private disposed = false;
  private volume = DEFAULT_VOLUME;
  private clickVolume = DEFAULT_CLICK_VOLUME;

  private readonly keys = new Map<number, HeldKey>();
  private pedalDown = false;
  private asleep: { at: number; play: (output: Output) => void }[] = [];
  private pulse = { audioTime: -1, seenAt: 0 };

  get state(): AudioState {
    return this.current;
  }

  /** True once every key asked for with `load` can sound. */
  get ready() {
    return this.current.ready;
  }

  /** From asking for a sound to hearing it, in ms. 0 before `unlock`. */
  get outputLatencyMs() {
    return this.output ? reportedLatencyMs(this.output.context) : 0;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Call it from a click or key press. After that, interruptions repair themselves. */
  unlock = async (): Promise<void> => {
    if (this.disposed) return;
    if (!this.unlocked) {
      this.unlocked = true;
      for (const type of WAKING_EVENTS) window.addEventListener(type, this.wake, true);
      document.addEventListener("visibilitychange", this.wake);
      navigator.mediaDevices?.addEventListener("devicechange", this.wake);
    }
    await this.resume();
  };

  /** Loads the recordings for a range of keys first. Resolves when they can sound. Never rejects. */
  load(range?: [number, number]): Promise<void> {
    return this.bank.load(range);
  }

  noteOn(midi: number, velocity: number) {
    this.keys.get(midi)?.voice?.damp(0, RESTRIKE_SECONDS);
    const key: HeldKey = { voice: null, up: false };
    this.keys.set(midi, key);
    this.whenRunning(performance.now(), ({ voices }) => {
      const sample = this.bank.pick(midi, velocity);
      if (sample && this.keys.get(midi) === key) key.voice = voices.strike(sample, 0);
    });
  }

  noteOff(midi: number) {
    const key = this.keys.get(midi);
    if (!key) return;
    key.up = true;
    if (!this.pedalDown || !key.voice) this.letGo(midi, key);
  }

  pedal(down: boolean) {
    this.pedalDown = down;
    if (down) return;
    for (const [midi, key] of this.keys) if (key.up) this.letGo(midi, key);
  }

  /** Sounds a note so that it is heard at `at` (performance.now() time), or at once if that is past. */
  schedule(note: { midi: number; at: number; durationMs: number; velocity: number }): Scheduled {
    return this.plan(note.at, ({ voices, clock, context }) => {
      const sample = this.bank.pick(note.midi, note.velocity);
      if (!sample) return null;
      const start = Math.max(clock.toAudioTime(note.at), context.currentTime);
      const voice = voices.strike(sample, start);
      voice.damp(start + note.durationMs / 1000);
      return voice;
    });
  }

  click({ at, accent }: { at: number; accent: boolean }): Scheduled {
    return this.plan(at, ({ voices, clock }) => voices.click(accent, clock.toAudioTime(at)));
  }

  /** Fades everything quickly and drops what was planned. */
  stopAll = () => {
    this.asleep = [];
    this.keys.clear();
    this.output?.voices.stopAll();
  };

  /** 0 to 1. */
  setVolume(volume: number) {
    this.volume = volume;
    this.output?.voices.setVolume(loudness(volume));
  }

  /** 0 to 1. */
  setClickVolume(volume: number) {
    this.clickVolume = volume;
    this.output?.voices.setClickVolume(loudness(volume));
  }

  dispose() {
    this.disposed = true;
    this.stopAll();
    this.bank.stop();
    for (const type of WAKING_EVENTS) window.removeEventListener(type, this.wake, true);
    document.removeEventListener("visibilitychange", this.wake);
    navigator.mediaDevices?.removeEventListener("devicechange", this.wake);
    const context = this.output?.context;
    this.output = null;
    this.listeners.clear();
    if (context) setTimeout(() => void context.close().catch(() => {}), 60);
  }

  private letGo(midi: number, key: HeldKey) {
    key.voice?.damp(0);
    this.keys.delete(midi);
  }

  private plan(at: number, start: (output: Output) => Voice | null): Scheduled {
    let voice: Voice | null = null;
    let cancelled = false;
    this.whenRunning(at, (output) => {
      if (!cancelled) voice = start(output);
    });
    return {
      cancel: () => {
        if (voice && !voice.cancel()) return false;
        cancelled = true;
        return true;
      },
      release: () => voice?.damp(0),
    };
  }

  /** Plays now if the output is awake, otherwise wakes it and plays if that is quick enough. */
  private whenRunning(at: number, play: (output: Output) => void) {
    if (!this.unlocked || this.disposed) return;
    this.replaceIfDead();
    if (this.output?.context.state === "running") {
      play(this.output);
      return;
    }
    const now = performance.now();
    this.asleep = [...this.asleep.filter((sound) => sound.at > now - WAIT_MS), { at, play }];
    void this.resume();
  }

  private readonly wake = () => {
    if (!document.hidden && this.output?.context.state !== "running") void this.resume();
  };

  private async resume() {
    if (this.disposed) return;
    this.output ??= this.createOutput();
    const { context } = this.output;
    if (context.state === "running") return;
    // Without a user gesture resume() can stay pending for ever.
    const patience = new Promise((resolve) => setTimeout(resolve, 1000));
    await Promise.race([context.resume().catch(() => {}), patience]);
    this.publish();
  }

  private createOutput(): Output {
    const context = new AudioContext({ latencyHint: "interactive" });
    context.onstatechange = () => {
      if (this.output?.context !== context) return;
      if (context.state === "running") this.playWaiting();
      this.publish();
    };
    const voices = new Voices(context, loudness(this.volume), loudness(this.clickVolume));
    return { context, voices, clock: new AudioClock(context) };
  }

  private playWaiting() {
    const { output, asleep } = this;
    this.asleep = [];
    const now = performance.now();
    if (output) for (const { at, play } of asleep) if (at > now - WAIT_MS) play(output);
  }

  private replaceIfDead() {
    if (!this.output) return;
    const { context } = this.output;
    const now = performance.now();
    if (context.state !== "running" || context.currentTime !== this.pulse.audioTime) {
      this.pulse = { audioTime: context.currentTime, seenAt: now };
      if (context.state !== "closed") return;
    } else if (now - this.pulse.seenAt < STALL_MS) return;
    context.onstatechange = null;
    void context.close().catch(() => {});
    this.keys.clear();
    this.output = null;
  }

  private publish() {
    const running = this.output?.context.state === "running";
    const next = { ...this.bank.progress, running };
    const { current } = this;
    if (
      next.ready === current.ready &&
      next.loaded === current.loaded &&
      next.total === current.total &&
      next.failed === current.failed &&
      next.running === current.running
    )
      return;
    this.current = next;
    for (const listener of this.listeners) listener();
  }
}

/** Sliders feel even when loudness grows with the square. */
const loudness = (volume: number) => Math.min(1, Math.max(0, volume)) ** 2;
