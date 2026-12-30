import { quantise, type OnsetGroup } from "./quantise.ts";
import { median, QUARTER, RIGHT, type Bar } from "./units.ts";

/** One struck moment of a recording made without a click. */
export interface Moment {
  seconds: number;
  /** How strongly it marks the beat: louder, fuller, lower and longer moments count for more. */
  weight: number;
}

const FRAME = 0.01;
const SLOWEST = 1.25;
const FASTEST = 0.32;

/** Finds a steady-ish beat in free playing. Returns beat times in seconds covering all moments. */
export function trackBeats(moments: Moment[]): number[] {
  let best: { beats: number[]; cost: number } | null = null;
  for (const period of likelyPeriods(moments)) {
    const beats = follow(moments, period);
    const cost = readingCost(moments, beats) + 1.1 * Math.log2(period / 0.62) ** 2;
    if (!best || cost < best.cost) best = { beats, cost };
  }
  return best!.beats;
}

/** Beat lengths at which the playing repeats itself, from a histogram of gaps between moments. */
function likelyPeriods(moments: Moment[]): number[] {
  const bins = new Float64Array(Math.ceil((SLOWEST * 4) / FRAME) + 4);
  for (let i = 0; i < moments.length; i++)
    for (let j = i + 1; j < moments.length; j++) {
      const gap = (moments[j].seconds - moments[i].seconds) / FRAME;
      if (gap >= bins.length - 2) break;
      const strength = moments[i].weight * moments[j].weight;
      const bin = Math.round(gap);
      for (let k = -2; k <= 2; k++)
        if (bin + k >= 0) bins[bin + k] += strength * Math.exp(-((bin + k - gap) ** 2) / 3);
    }
  const scored: { period: number; score: number }[] = [];
  for (let period = FASTEST; period <= SLOWEST; period *= 1.01) {
    let score = 0;
    for (let k = 1; k <= 4; k++) score += bins[Math.round((k * period) / FRAME)] / k;
    scored.push({ period, score });
  }
  const peaks = scored
    .filter(
      ({ score }, i) =>
        score >= (scored[i - 1]?.score ?? 0) && score >= (scored[i + 1]?.score ?? 0),
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((peak) => peak.period);
  const related = peaks.flatMap((period) => [period, period / 2, period * 2, period * 1.5]);
  const inRange = related.filter((period) => period >= FASTEST && period <= SLOWEST);
  if (!inRange.length) return [0.6];
  return inRange.filter(
    (period, i) => inRange.findIndex((p) => Math.abs(p / period - 1) < 0.02) === i,
  );
}

/** Dynamic-programming beat tracking: each beat wants a strong moment and an even step. */
function follow(moments: Moment[], period: number): number[] {
  const origin = moments[0].seconds - period;
  const frames = Math.ceil((moments[moments.length - 1].seconds - origin + period) / FRAME) + 1;
  const strength = new Float64Array(frames);
  for (const { seconds, weight } of moments) {
    const centre = (seconds - origin) / FRAME;
    for (let f = Math.max(0, Math.ceil(centre - 6)); f <= centre + 6 && f < frames; f++)
      strength[f] = Math.max(strength[f], weight * Math.exp(-((f - centre) ** 2) / 8));
  }
  const shortest = Math.round((period * 0.7) / FRAME);
  const longest = Math.round((period * 1.45) / FRAME);
  const unevenness: number[] = [];
  for (let step = shortest; step <= longest; step++)
    unevenness.push(100 * Math.log((step * FRAME) / period) ** 2);
  const score = new Float64Array(frames);
  const previous = new Int32Array(frames).fill(-1);
  for (let f = 0; f < frames; f++) {
    let best = 0;
    for (let step = shortest; step <= longest && step <= f; step++) {
      const candidate = score[f - step] - unevenness[step - shortest];
      if (candidate > best) {
        best = candidate;
        previous[f] = f - step;
      }
    }
    score[f] = best + strength[f];
  }
  let last = frames - 1;
  for (let f = Math.max(0, frames - 1 - longest); f < frames; f++)
    if (score[f] > score[last]) last = f;
  const beats: number[] = [];
  for (let f = last; f >= 0; f = previous[f]) beats.unshift(origin + f * FRAME);

  const nearest = refine(beats, moments, period);
  const lastMoment = moments[moments.length - 1].seconds;
  while (nearest[0] > moments[0].seconds + 0.04) nearest.unshift(nearest[0] - period);
  while (nearest.length < 2 || nearest[nearest.length - 1] <= lastMoment)
    nearest.push(nearest[nearest.length - 1] + period);
  return nearest;
}

/** Moves beats off the frame grid, part of the way to the moment they belong to. */
function refine(beats: number[], moments: Moment[], period: number): number[] {
  let m = 0;
  return beats.map((beat) => {
    while (
      m + 1 < moments.length &&
      Math.abs(moments[m + 1].seconds - beat) <= Math.abs(moments[m].seconds - beat)
    )
      m++;
    const miss = moments[m].seconds - beat;
    return Math.abs(miss) < period * 0.12 ? beat + miss * 0.8 : beat;
  });
}

/** Converts seconds to beats by drawing straight lines between tracked beats. */
export function beatWarp(beats: number[]): (seconds: number) => number {
  return (seconds) => {
    let low = 0;
    let high = beats.length - 2;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (beats[middle] <= seconds) low = middle;
      else high = middle - 1;
    }
    return low + (seconds - beats[low]) / (beats[low + 1] - beats[low]);
  };
}

function readingCost(moments: Moment[], beats: number[]): number {
  const warp = beatWarp(beats);
  const period = median(beats.slice(1).map((beat, i) => beat - beats[i]));
  const groups = moments.map(({ seconds }, moment): OnsetGroup => ({
    hand: RIGHT,
    at: Math.max(0, warp(seconds)) * QUARTER,
    moment,
  }));
  const bars = beats.map((_, i): Bar => ({
    start: i * QUARTER,
    length: QUARTER,
    beats: 1,
    beatType: 4,
  }));
  const { cost } = quantise(groups, bars, {
    spread: () => (0.025 / period) * QUARTER,
    allowMixed: false,
  });
  const struck = new Set(groups.map((group) => Math.round(group.at / QUARTER)));
  const silent = beats.length - struck.size;
  // Between two readings that are as easy, the beat is where the weight falls.
  const mean = moments.reduce((sum, moment) => sum + moment.weight, 0) / moments.length;
  const onBeat = moments.filter(
    (_, i) => Math.abs(groups[i].at - Math.round(groups[i].at / QUARTER) * QUARTER) < 3,
  );
  const stress =
    onBeat.reduce((sum, { weight }) => sum + weight, 0) / (onBeat.length || 1) / mean - 1;
  return (cost + silent * 0.6) / moments.length - stress;
}

/**
 * Guesses three or four beats in a bar and how many beats come before the first barline, from which
 * beats carry the weight. `accents` holds one number per beat.
 */
export function guessBar(accents: number[]): { beats: 3 | 4; upbeat: number } {
  const mean = accents.reduce((a, b) => a + b, 0) / accents.length;
  const strongest = (size: number) => {
    let best = { upbeat: 0, score: -Infinity };
    for (let phase = 0; phase < size; phase++) {
      const strong = accents.filter((_, i) => i % size === phase);
      if (!strong.length) continue;
      // The first struck beat is a barline more often than not.
      const score =
        strong.reduce((a, b) => a + b, 0) / strong.length - mean + (phase === 0 ? 0.12 : 0);
      if (score > best.score) best = { upbeat: phase, score };
    }
    return best;
  };
  const three = strongest(3);
  const four = strongest(4);
  const inThree = accents.length >= 9 && three.score > four.score * 1.15 + 0.05;
  return inThree ? { beats: 3, upbeat: three.upbeat } : { beats: 4, upbeat: four.upbeat };
}
