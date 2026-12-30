/** Offsets that differ by more than this mean the output changed, not that the reading was noisy. */
const JUMP_MS = 40;
const MAX_LATENCY_MS = 600;

/** What the browser says about the delay between playing and hearing. Not every browser knows. */
export const reportedLatencyMs = ({ baseLatency, outputLatency }: AudioContext) =>
  ((baseLatency || 0) + (outputLatency || 0)) * 1000;

/**
 * Converts performance.now() time to audio time, so that a sound is HEARD at the requested moment:
 * the delay of the speakers is already taken off. Readings of the audio clock are a little noisy,
 * so they are averaged.
 */
export class AudioClock {
  /** Audio time minus performance time, in ms. */
  private offset = 0;
  private readings = 0;
  private lastReading = NaN;

  constructor(private readonly context: AudioContext) {}

  toAudioTime(at: number): number {
    this.read();
    return (at + this.offset) / 1000;
  }

  private read() {
    const { currentTime } = this.context;
    const ahead = currentTime * 1000 - performance.now();
    const heard = this.context.getOutputTimestamp?.();
    let offset = ahead - reportedLatencyMs(this.context);
    let reading = currentTime;
    if (heard?.contextTime && heard.performanceTime) {
      // Some browsers answer with stale or zero values. A true one trails currentTime a little.
      const measured = heard.contextTime * 1000 - heard.performanceTime;
      if (measured < ahead + 20 && measured > ahead - MAX_LATENCY_MS) {
        offset = measured;
        reading = heard.performanceTime;
      }
    }
    if (reading === this.lastReading) return;
    this.lastReading = reading;
    if (Math.abs(offset - this.offset) > JUMP_MS) this.readings = 0;
    this.readings++;
    this.offset += (offset - this.offset) / Math.min(this.readings, 20);
  }
}
