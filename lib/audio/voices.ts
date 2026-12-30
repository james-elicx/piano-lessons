import { Instrument } from "@/vendor/openpiano/audio/instrument";
import type { PickedSample } from "./samples";

const MAX_VOICES = 64;
const ATTACK_SECONDS = 0.002;
const FADE_SECONDS = 0.04;
/** Audio is rendered a little ahead, so a sound this close to its start can no longer be stopped. */
const COMMITTED_SECONDS = 0.01;

/** Voices brings its own recordings to each note. */
const NO_SAMPLES = {
  has: () => false,
  get: (name: string): never => {
    throw new Error(`No recording ${name}.`);
  },
};

/** One sounding or coming note. */
export interface Voice {
  /** Lets the damper fall at an audio time. How long the string needs depends on the string. */
  damp(at: number, seconds?: number): void;
  /** Stops it before it starts. False if it has started. */
  cancel(): boolean;
}

interface Tracked extends Voice {
  startsAt: number;
  damped: boolean;
  fade(): void;
}

/**
 * Everything between a recording and the speakers. It works on any audio context, so tests can
 * render it offline.
 *
 * The room, tone and limiter come from OpenPiano's Instrument. Its own note scheduling cannot take
 * a note back, so notes are made here.
 */
export class Voices {
  private instrument: Instrument;
  private readonly speakers: AudioNode;
  private readonly clickLevel: GainNode;
  private readonly clickSounds: Record<"plain" | "accent", AudioBuffer>;
  private readonly live = new Set<Tracked>();

  constructor(
    private readonly context: BaseAudioContext,
    private volume: number,
    clickVolume: number,
  ) {
    // Piano and clicks are each within range, but together they might not be.
    const safety = context.createWaveShaper();
    safety.curve = softLimit();
    const speakers = context.createGain();
    speakers.gain.value = 0.5;
    this.speakers = speakers;
    this.speakers.connect(safety).connect(context.destination);
    this.instrument = this.createInstrument();
    this.clickLevel = context.createGain();
    this.clickLevel.gain.value = clickVolume;
    this.clickLevel.connect(this.speakers);
    this.clickSounds = {
      plain: woodblock(context, 1650, 0.62),
      accent: woodblock(context, 2300, 0.85),
    };
  }

  get size() {
    return this.live.size;
  }

  setVolume(level: number) {
    this.volume = level;
    this.instrument.setVolume(level);
  }

  setClickVolume(level: number) {
    this.clickLevel.gain.setTargetAtTime(level, this.context.currentTime, 0.01);
  }

  strike({ buffer, speed, level, release }: PickedSample, at: number): Voice {
    this.makeRoom();
    const envelope = this.context.createGain();
    const startsAt = Math.max(at, this.context.currentTime);
    envelope.gain.setValueAtTime(0, startsAt);
    envelope.gain.linearRampToValueAtTime(level, startsAt + ATTACK_SECONDS);
    // Private in the vendored class, which is kept close to upstream.
    envelope.connect(this.instrument["input"]);
    return this.start(buffer, startsAt, envelope, speed, release);
  }

  click(accent: boolean, at: number): Voice {
    const envelope = this.context.createGain();
    envelope.connect(this.clickLevel);
    const startsAt = Math.max(at, this.context.currentTime);
    return this.start(this.clickSounds[accent ? "accent" : "plain"], startsAt, envelope);
  }

  /** Quick fade of everything, and nothing that was planned will start. */
  stopAll() {
    for (const voice of this.live) if (!voice.cancel()) voice.fade();
    // The room would go on ringing for a second, so it is replaced along with the notes in it.
    this.instrument.stop();
    this.instrument = this.createInstrument();
  }

  private createInstrument() {
    const instrument = new Instrument(this.context, NO_SAMPLES, this.volume, true);
    const output = instrument["gate"];
    output.disconnect();
    output.connect(this.speakers);
    return instrument;
  }

  private start(
    buffer: AudioBuffer,
    startsAt: number,
    envelope: GainNode,
    speed = 1,
    release = FADE_SECONDS,
  ): Voice {
    const { context } = this;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = speed;
    source.connect(envelope);
    source.start(startsAt);
    let stopsAt = Infinity;
    const damp = (at: number, seconds: number) => {
      const from = Math.max(at, context.currentTime, startsAt + ATTACK_SECONDS);
      // Whoever lets go first wins: a key is not held down again by a later plan.
      if (from + seconds >= stopsAt) return;
      stopsAt = from + seconds;
      // An exponential fall from wherever the level is now: 60 dB in `seconds`, and no step.
      envelope.gain.setTargetAtTime(0, from, seconds / 6.9);
      source.stop(stopsAt);
    };
    const voice: Tracked = {
      startsAt,
      damped: false,
      damp(at, seconds = release) {
        voice.damped = true;
        damp(at, seconds);
      },
      fade() {
        voice.damped = true;
        damp(context.currentTime, FADE_SECONDS);
      },
      cancel: () => {
        if (startsAt <= context.currentTime + COMMITTED_SECONDS) return false;
        source.stop();
        forget();
        return true;
      },
    };
    const forget = () => {
      envelope.disconnect();
      this.live.delete(voice);
    };
    source.onended = forget;
    this.live.add(voice);
    return voice;
  }

  /** Beyond the limit, the oldest damped note goes first, then the oldest of all. */
  private makeRoom() {
    if (this.live.size < MAX_VOICES) return;
    const started = [...this.live].filter(({ startsAt }) => startsAt <= this.context.currentTime);
    const oldest = started.find(({ damped }) => damped) ?? started[0];
    if (!oldest) return;
    oldest.fade();
    this.live.delete(oldest);
  }
}

/** Straight up to 0.8, then bending towards 1. The input is halved, so it covers levels up to 2. */
function softLimit() {
  const curve = new Float32Array(2049);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1) - 0.5) * 4;
    const over = Math.abs(x) - 0.8;
    curve[i] = over <= 0 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh(over / 0.18));
  }
  return curve;
}

/** A dry knock with overtones that are not in tune with anything, so it stands out from a piano. */
function woodblock(context: BaseAudioContext, pitch: number, peak: number) {
  const { sampleRate } = context;
  const buffer = context.createBuffer(1, Math.round(sampleRate * 0.09), sampleRate);
  const data = buffer.getChannelData(0);
  const partials = [
    { ratio: 1, gain: 1, decay: 0.016 },
    { ratio: 1.53, gain: 0.55, decay: 0.01 },
    { ratio: 2.71, gain: 0.3, decay: 0.004 },
  ];
  let highest = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / sampleRate;
    for (const { ratio, gain, decay } of partials) {
      data[i] += gain * Math.exp(-t / decay) * Math.sin(2 * Math.PI * pitch * ratio * t);
    }
    highest = Math.max(highest, Math.abs(data[i]));
  }
  for (let i = 0; i < data.length; i++) data[i] *= peak / highest;
  return buffer;
}
