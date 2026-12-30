import { windowsFor, type Windows } from "./timeline";
import type { Now } from "./types";

/** Limits of the learner's pace, as real time over written time at the practice tempo. */
const MIN_PACE = 0.4;
const MAX_PACE = 2.5;
/** Intervals used to find the pace before anything is measured against it. */
const SETTLING_INTERVALS = 3;
/** While settling, an interval this many times the pace so far is a hesitation. */
const HESITATION = 2;
/** After that the pace follows the learner by this share of each error, per pulse... */
const FOLLOW = 0.15;
/** ...and an error counts for at most this share of a pulse, so a hesitation hardly moves it. */
const FOLLOW_LIMIT = 0.25;
/** A chord spread over more than this was searched for, not rolled. */
const ROLL_MS = 350;

interface Interval {
  written: number;
  real: number;
}

/** When a moment is due, given how the learner has been playing. */
export interface Due {
  /** The two differ after a rolled chord: its beat may have been its first key or its last. */
  from: Now;
  to: Now;
  windows: Windows;
  /** Real ms per ms at the written tempo. */
  stretch: number;
}

export function offBy({ from, to }: Due, time: Now): number {
  if (time < from) return time - from;
  return time > to ? time - to : 0;
}

/**
 * The learner's own pace in wait mode, where there is no beat to follow. Each moment is due a
 * written interval after the one before it, at that pace, so what is measured is whether the note
 * lengths are in proportion and even. Positions are ms at the written tempo.
 */
export class Rhythm {
  /** Real ms per ms at the written tempo, or null before anything is known. */
  private stretch: number | null = null;
  private settling: Interval[] = [];
  private last: { pos: number; from: Now; to: Now } | null = null;
  /** What the moment being played teaches: a first idea of the pace, or a correction to it. */
  private sample: Interval | null = null;
  private follows = false;

  /** False when the next moment has nothing to be measured from. */
  get started() {
    return this.last !== null;
  }

  stretchAt(speed: number) {
    return this.stretch ?? 1 / speed;
  }

  /** A new pass may be played at a new pace. */
  startPass() {
    this.settling = [];
    this.last = null;
    this.sample = null;
    this.follows = false;
  }

  /** Playing was interrupted. The pace stays. */
  interrupt() {
    this.last = null;
    this.sample = null;
    this.follows = false;
  }

  /** Every key of a moment is down. The pace is learned here, from the middle of one chord to the
   * middle of the next: their first keys alone would make every chord look early. */
  completed(pos: number, first: Now, last: Now, pulse: number, speed: number) {
    const next = { pos, from: last - first > ROLL_MS ? last : first, to: last };
    if (this.last && this.follows) {
      const before = this.stretchAt(speed);
      const limit = pulse * before * FOLLOW_LIMIT;
      const error = middle(next) - middle(this.last) - (pos - this.last.pos) * before;
      const change = (FOLLOW * Math.max(-limit, Math.min(limit, error))) / pulse;
      this.stretch = Math.min(MAX_PACE / speed, Math.max(MIN_PACE / speed, before + change));
    }
    if (this.last && this.sample) {
      const real = middle(next) - middle(this.last);
      if (isPace((real * speed) / this.sample.written)) this.sample.real = real;
      this.stretch = bestFit(this.settling, 1 / speed);
    }
    this.sample = null;
    this.last = next;
  }

  /** The first key of a moment went down. Tells when it was due. */
  arrive(pos: number, time: Now, pulse: number, speed: number): Due {
    const before = this.stretchAt(speed);
    const due = (from: Now, to: Now, stretch: number): Due => ({
      from,
      to,
      stretch,
      windows: windowsFor(pulse * stretch),
    });
    this.follows = this.settling.length === SETTLING_INTERVALS;
    if (!this.last) return due(time, time, before);

    const written = pos - this.last.pos;
    const expected = written * before;
    const measured = due(this.last.from + expected, this.last.to + expected, before);

    if (!this.follows) {
      const real = time - middle(this.last);
      const hesitated = this.settling.length > 0 && real > expected * HESITATION;
      if (hesitated || !isPace((real * speed) / written)) return measured;
      this.sample = { written, real };
      this.settling.push(this.sample);
      this.stretch = bestFit(this.settling, 1 / speed);
      return due(time, time, this.stretch);
    }

    return measured;
  }
}

const isPace = (pace: number) => pace >= MIN_PACE && pace <= MAX_PACE;

const middle = ({ from, to }: { from: Now; to: Now }) => (from + to) / 2;

/** The pace that leaves the least time unexplained, so one odd interval is outvoted. In a tie, the
 * one closest to `usual`. */
function bestFit(intervals: readonly Interval[], usual: number) {
  const sum = (of: (interval: Interval) => number) =>
    intervals.reduce((total, interval) => total + of(interval), 0);
  const overall = sum((i) => i.real) / sum((i) => i.written);
  const even = intervals.every(({ written, real }) => {
    const share = real / (written * overall);
    return share > 0.85 && share < 1.15;
  });
  if (even) return overall;
  const distance = (stretch: number) => Math.abs(Math.log(stretch / usual));
  const left = (stretch: number) => sum((i) => Math.abs(i.real - i.written * stretch));
  return intervals
    .map(({ written, real }) => real / written)
    .reduce((best, stretch) => {
      const gain = left(best) - left(stretch);
      if (Math.abs(gain) < 1) return distance(stretch) < distance(best) ? stretch : best;
      return gain > 0 ? stretch : best;
    });
}
