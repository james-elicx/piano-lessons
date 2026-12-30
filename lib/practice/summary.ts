import { BEAT_EPSILON } from "@/lib/score/time";
import type { Hand, Score } from "@/lib/score/types";
import type { Windows } from "./timeline";
import type { MeasureStats, NoteResult, PassSummary, PracticeConfig, Tendency } from "./types";

export interface JudgedNote {
  result: NoteResult;
  windows: Windows;
  /** Wait mode: where the note is written (ms at the written tempo), when it was played, and the
   * learner's own pace by then (real ms per written ms). */
  played?: { pos: number; time: number; stretch: number };
}

/** A wrong key costs half a note: hitting a neighbour instead of the note already costs the note. */
const WRONG_WEIGHT = 0.5;
/** A mistimed note, next to a missed or wrong one, when looking for the bar to work on. */
const MISTIMED_WEIGHT = 0.25;
/** Fewer hits than this say nothing about a tendency, and fewer moments nothing about a pace. */
const MIN_HITS_FOR_TENDENCY = 4;
const MIN_MOMENTS_FOR_PACE = 6;
/** Wait mode: a pace that changes by this share from start to end is worth mentioning. */
const PACE_CHANGE = 0.08;

interface Hit {
  beat: number;
  hand: Hand;
  measure: number;
  good: boolean;
  /** Limited to the hit window: in wait mode one long hesitation must not drown every other note. */
  delta: number;
  goodWindow: number;
  hitWindow: number;
  played: JudgedNote["played"];
}

export function summarise(
  score: Score,
  config: PracticeConfig,
  judged: readonly JudgedNote[],
): PassSummary {
  const hits: Hit[] = [];
  const missed: NoteResult[] = [];
  const wrong: NoteResult[] = [];
  for (const { result, windows, played } of judged) {
    if (result.judgement === "wrong") wrong.push(result);
    else if (result.judgement === "missed") missed.push(result);
    else if (result.note && result.deltaMs !== null)
      hits.push({
        beat: result.beat,
        hand: result.note.hand,
        measure: result.measure,
        good: result.judgement === "good",
        delta: Math.max(-windows.hit, Math.min(windows.hit, result.deltaMs)),
        goodWindow: windows.good,
        hitWindow: windows.hit,
        played,
      });
  }
  const expected = hits.length + missed.length;
  const deltas = hits.map((hit) => hit.delta);

  const measures = score.measures
    .filter(
      (m) =>
        m.onset < config.endBeat - BEAT_EPSILON &&
        m.onset + m.length > config.startBeat + BEAT_EPSILON,
    )
    .map(({ index }): MeasureStats => {
      const own = hits.filter((hit) => hit.measure === index);
      const ownMissed = missed.filter((result) => result.measure === index).length;
      return {
        measure: index,
        expected: own.length + ownMissed,
        hit: own.length,
        onTime: own.filter((hit) => hit.good).length,
        missed: ownMissed,
        wrong: wrong.filter((result) => result.measure === index).length,
        meanDeltaMs: own.length ? mean(own.map((hit) => hit.delta)) : null,
      };
    });

  const hand = (name: Hand) => {
    const own = hits.filter((hit) => hit.hand === name);
    return {
      expected: own.length + missed.filter((result) => result.note?.hand === name).length,
      hit: own.length,
      onTime: own.filter((hit) => hit.good).length,
      meanDeltaMs: own.length ? mean(own.map((hit) => hit.delta)) : null,
    };
  };

  const attempts = expected + wrong.length * WRONG_WEIGHT;
  return {
    mode: config.mode,
    hands: config.hands,
    speed: config.speed,
    startBeat: config.startBeat,
    endBeat: config.endBeat,
    expected,
    hit: hits.length,
    missed: missed.length,
    wrong: wrong.length,
    accuracy: attempts ? hits.length / attempts : 1,
    timing: hits.length ? hits.filter((hit) => hit.good).length / hits.length : expected ? 0 : 1,
    meanDeltaMs: mean(deltas),
    spreadMs: spread(deltas),
    tendency: config.mode === "tempo" ? tendencyAgainstBeat(hits) : tendencyOfPace(hits),
    byHand: { left: hand("left"), right: hand("right") },
    measures,
    weakestMeasure: weakest(measures),
  };
}

function weakest(measures: readonly MeasureStats[]): number | null {
  let worst: number | null = null;
  let most = 0;
  for (const m of measures) {
    const trouble = m.missed + m.wrong + (m.hit - m.onTime) * MISTIMED_WEIGHT;
    if (trouble > most) {
      most = trouble;
      worst = m.measure;
    }
  }
  return worst;
}

const direction = (value: number): Tendency => (value < 0 ? "rushing" : "dragging");

function tendencyAgainstBeat(hits: readonly Hit[]): Tendency {
  if (hits.length < MIN_HITS_FOR_TENDENCY) return "steady";
  const deltas = hits.map((hit) => hit.delta);
  const good = mean(hits.map((hit) => hit.goodWindow));
  const centre = mean(deltas);
  const width = spread(deltas);

  // A player whose own tempo is off slides from one side of the beat to the other, which can
  // average out to nothing.
  const beats = hits.map((hit) => hit.beat);
  const line = fitLine(beats, deltas);
  const change = line.slope * (Math.max(...beats) - Math.min(...beats));
  const end = line.at(Math.max(...beats));
  const explained = width > 0 && spread(line.rest) ** 2 <= width ** 2 / 2;
  const driftsAway = change * end > 0 && Math.abs(end) >= good * 0.4;
  if (explained && driftsAway && Math.abs(change) >= good) return direction(change);

  if (Math.abs(centre) >= good * 0.4 && Math.abs(centre) >= width * 0.8) return direction(centre);
  return width >= good * 0.8 ? "uneven" : "steady";
}

/** In wait mode there is no beat to be ahead of: rushing means getting faster. */
function tendencyOfPace(hits: readonly Hit[]): Tendency {
  const moments = new Map<number, Hit[]>();
  for (const hit of hits) moments.set(hit.beat, [...(moments.get(hit.beat) ?? []), hit]);
  const all = [...moments.values()];

  const change = paceChange(all);
  if (Math.abs(change) >= PACE_CHANGE) return direction(change);

  // One delta for each moment, so that rolled chords do not look late, and without the one that is
  // furthest off, so that a single hesitation in a short section does not look uneven.
  const deltas = all
    .map((moment) => moment.map((hit) => hit.delta).reduce(nearestToZero))
    .sort((a, b) => Math.abs(a) - Math.abs(b))
    .slice(0, -1);
  if (deltas.length < MIN_HITS_FOR_TENDENCY) return "steady";
  const good = mean(hits.map((hit) => hit.goodWindow));
  return spread(deltas) >= good * 0.8 ? "uneven" : "steady";
}

/**
 * How much slower the learner became from the first moment to the last, as a share of their pace.
 * Negative is faster. Played against written time is a straight line at an even pace and bends when
 * the pace changes, which shows long before any single interval looks odd. 0 when the bend does not
 * stand out from ordinary unevenness.
 */
function paceChange(moments: readonly Hit[][]): number {
  if (moments.length < MIN_MOMENTS_FOR_PACE) return 0;
  const written: number[] = [];
  const played: number[] = [];
  let before: { pos: number; time: number } | null = null;
  for (const moment of moments) {
    const first = moment.reduce((a, b) => ((b.played?.time ?? 0) < (a.played?.time ?? 0) ? b : a));
    if (!first.played) return 0;
    const { pos, time, stretch } = first.played;
    if (before) {
      const expected = (pos - before.pos) * stretch;
      const real = time - before.time;
      // A hesitation or a pause says nothing about the pace, so it is taken out.
      const hesitated = Math.abs(real - expected) > first.hitWindow;
      played.push(played[played.length - 1] + (hesitated ? expected : real));
    } else played.push(0);
    written.push(pos);
    before = { pos, time };
  }

  const line = fitLine(written, played);
  const bend = fitLine(
    written,
    written.map((pos) => (pos - written[0]) ** 2),
  ).rest;
  const curve =
    mean(bend.map((value, i) => value * line.rest[i])) / mean(bend.map((value) => value ** 2));
  const noise = spread(line.rest.map((value, i) => value - curve * bend[i]));
  const length = written[written.length - 1] - written[0];
  const depth = (Math.abs(curve) * length ** 2) / 4;
  return depth >= noise * 2 ? (2 * curve * length) / line.slope : 0;
}

/** The straight line through some points, and what it leaves unexplained. */
function fitLine(xs: readonly number[], ys: readonly number[]) {
  const middle = mean(xs);
  const centre = mean(ys);
  const width = mean(xs.map((x) => (x - middle) ** 2));
  const slope = width && mean(xs.map((x, i) => (x - middle) * (ys[i] - centre))) / width;
  const at = (x: number) => centre + slope * (x - middle);
  return { slope, at, rest: ys.map((y, i) => y - at(xs[i])) };
}

const nearestToZero = (a: number, b: number) => (Math.abs(b) < Math.abs(a) ? b : a);

const mean = (values: readonly number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

function spread(values: readonly number[]) {
  const centre = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - centre) ** 2)));
}
