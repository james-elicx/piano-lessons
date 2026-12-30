import { BEAT_EPSILON, measureIndexAt, pulseLength, timeSignatureAt } from "@/lib/score/time";
import type { Score } from "@/lib/score/types";

export interface Pulse {
  beat: number;
  /** First pulse of a full bar. */
  accent: boolean;
}

interface Bar {
  onset: number;
  length: number;
  pulse: number;
  /** Beats of the full bar that come before `onset`. Above 0 only for a pickup. */
  phase: number;
}

function bars(score: Score): Bar[] {
  let openLength = 0;
  return score.measures.map(({ onset, length, sourceIndex }) => {
    const time = timeSignatureAt(score, onset);
    const full = (time.beats * 4) / time.beatType;
    const missing = full - length;
    // A short bar is the END of a full one if it opens the piece, or if it completes a short bar
    // before it (a repeat sign in the middle of a bar splits it in two).
    const completes = openLength > 0 && Math.abs(openLength + length - full) < BEAT_EPSILON;
    const pickup = missing > BEAT_EPSILON && (sourceIndex === 0 || completes);
    openLength = missing > BEAT_EPSILON && !pickup ? length : 0;
    return { onset, length, pulse: pulseLength(time), phase: pickup ? missing : 0 };
  });
}

/** Every metronome click of the piece. */
export function metronomePulses(score: Score): Pulse[] {
  const pulses: Pulse[] = [];
  for (const { onset, length, pulse, phase } of bars(score)) {
    for (let i = Math.ceil((phase - BEAT_EPSILON) / pulse); ; i++) {
      const beat = onset + i * pulse - phase;
      if (beat >= onset + length - BEAT_EPSILON) break;
      pulses.push({ beat, accent: i === 0 });
    }
  }
  return pulses;
}

/** The clicks that lead to a beat, last `count` of them, whole pulses before it. The accent goes to
 * the one nearest to where a bar begins, since a learner may pause anywhere between two pulses. */
export function countInPulses(score: Score, to: number, count: number): Pulse[] {
  const bar = bars(score)[measureIndexAt(score, to)];
  if (!bar) return [];
  const { beats, beatType } = timeSignatureAt(score, to);
  const full = (beats * 4) / beatType;
  const place = bar.phase + to - bar.onset;
  return Array.from({ length: count }, (_, i) => {
    const before = (count - i) * bar.pulse;
    const inBar = (((place - before) % full) + full) % full;
    const accent = Math.min(inBar, full - inBar) < bar.pulse / 2 - BEAT_EPSILON;
    return { beat: to - before, accent };
  });
}
