import calibration from "@/vendor/openpiano/audio/calibration.json";

/** Recorded velocity layers, out of the 16 of the original piano. The middle one loads first. */
const LAYERS = [10, 7, 13] as const;
const LOWEST = 21;
const HIGHEST = 108;
const ROOT_STEP = 3;
const PARALLEL = 6;

export interface PickedSample {
  buffer: AudioBuffer;
  /** Playback rate that gives the wanted pitch. */
  speed: number;
  level: number;
  /** Seconds for the damped string to die away. */
  release: number;
}

export interface LoadProgress {
  /** Every key that was asked for can sound, if only from the middle layer. */
  ready: boolean;
  loaded: number;
  total: number;
  /** Not one recording could be loaded. */
  failed: boolean;
}

type FetchSample = (name: string) => Promise<AudioBuffer>;

/** The piano recordings. Loads the most useful ones first and makes do with what it has. */
export class SampleBank {
  progress: LoadProgress = { ready: false, loaded: 0, total: 0, failed: false };
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly settled = new Set<string>();
  private readonly loading = new Set<string>();
  private queue: string[] = [];
  private essential: string[] = [];
  private readonly waiting = new Set<() => void>();
  private stopped = false;

  constructor(
    private readonly fetchSample: FetchSample = fetchAndDecode,
    private readonly onProgress: () => void = () => {},
  ) {}

  /**
   * Resolves once every key in the range can sound. The rest follows in the background: the other
   * layers for the range, then the middle layer for the whole keyboard. Never rejects.
   */
  load([low, high]: [number, number] = [LOWEST, HIGHEST]): Promise<void> {
    const [middle, soft, loud] = LAYERS;
    const inRange = roots(low, high);
    const all = roots(LOWEST, HIGHEST);
    this.essential = inRange.map((root) => `${root}-${middle}`);
    // A recording that failed before gets another chance.
    for (const name of this.settled) if (!this.buffers.has(name)) this.settled.delete(name);
    this.queue = [
      ...new Set([
        ...this.essential,
        ...inRange.flatMap((root) => [`${root}-${soft}`, `${root}-${loud}`]),
        ...all.map((root) => `${root}-${middle}`),
      ]),
    ];
    this.fill();
    this.report();
    if (this.progress.ready || this.isEssentialSettled()) return Promise.resolve();
    return new Promise((resolve) => this.waiting.add(resolve));
  }

  /** The best recording there is for this key right now, or null before anything has loaded. */
  pick(midi: number, velocity: number): PickedSample | null {
    const key = calibration.keys[midi - LOWEST];
    if (!key) return null;
    const wanted = layerFor(velocity);
    const found = this.nearest(key.root, wanted);
    if (!found) return null;
    if (found.root !== key.root || found.layer !== wanted) this.want(`${key.root}-${wanted}`);
    const semitones = midi - found.root + key.tune / 100;
    return {
      buffer: found.buffer,
      speed: 2 ** (semitones / 12),
      level: (0.012 + 0.72 * velocity ** 1.48) * 10 ** (key.gains[found.layer - 1] / 20),
      release: key.release,
    };
  }

  stop() {
    this.stopped = true;
    this.queue = [];
    for (const resolve of this.waiting) resolve();
    this.waiting.clear();
  }

  private nearest(root: number, layer: number) {
    for (let distance = 0; distance <= HIGHEST - LOWEST; distance += ROOT_STEP) {
      for (const candidate of distance ? [root - distance, root + distance] : [root]) {
        for (const other of byDistance(layer)) {
          const buffer = this.buffers.get(`${candidate}-${other}`);
          if (buffer) return { root: candidate, layer: other, buffer };
        }
      }
    }
    return null;
  }

  private want(name: string) {
    if (this.settled.has(name) || this.loading.has(name) || this.queue[0] === name) return;
    this.queue = [name, ...this.queue.filter((queued) => queued !== name)];
    this.fill();
  }

  private fill() {
    while (!this.stopped && this.loading.size < PARALLEL) {
      const name = this.queue.shift();
      if (!name) return;
      if (!this.settled.has(name) && !this.loading.has(name)) void this.loadOne(name);
    }
  }

  private async loadOne(name: string) {
    this.loading.add(name);
    try {
      this.buffers.set(name, await this.fetchSample(name));
    } catch {
      // One missing recording is not worth stopping for: the nearest one stands in.
    }
    this.loading.delete(name);
    this.settled.add(name);
    this.fill();
    this.report();
  }

  private isEssentialSettled() {
    return this.essential.every((name) => this.settled.has(name));
  }

  private report() {
    if (this.stopped) return;
    const settled = this.essential.length > 0 && this.isEssentialSettled();
    this.progress = {
      ready: settled && this.buffers.size > 0,
      loaded: this.buffers.size,
      total: this.buffers.size + this.loading.size + this.queue.length,
      failed: settled && this.buffers.size === 0,
    };
    if (settled) {
      for (const resolve of this.waiting) resolve();
      this.waiting.clear();
    }
    this.onProgress();
  }
}

/** Recorded pitches needed for a range of keys. */
function roots(low: number, high: number) {
  const keys = calibration.keys.slice(Math.max(0, low - LOWEST), high - LOWEST + 1);
  return [...new Set(keys.map(({ root }) => root))];
}

function layerFor(velocity: number) {
  const midiVelocity = Math.min(127, Math.max(1, Math.round(velocity * 127)));
  const layer = calibration.layers.findIndex((top) => midiVelocity <= top) + 1;
  return byDistance(layer)[0];
}

const byDistance = (layer: number) =>
  [...LAYERS].sort((a, b) => Math.abs(a - layer) - Math.abs(b - layer));

let decoder: OfflineAudioContext | null = null;

async function fetchAndDecode(name: string): Promise<AudioBuffer> {
  const response = await fetch(`/piano/${name}.mp3`);
  if (!response.ok) throw new Error(`Could not load ${name}: ${response.status}`);
  const data = await response.arrayBuffer();
  // Decoding needs no permission to play, so loading can start before the first click.
  decoder ??= new OfflineAudioContext(2, 1, 44100);
  return decoder.decodeAudioData(data);
}
