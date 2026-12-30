import { BEAT_EPSILON, measureIndexAt } from "@/lib/score/time";
import type { Score } from "@/lib/score/types";
import type { EngravedMeasure, EngravedSheet } from "./engraving";

export interface SheetPosition {
  system: number;
  x: number;
  /** Performed measure. */
  measure: number;
}

/** A performed measure on paper. Repeats give several of these the same place. */
export interface PlacedMeasure {
  system: number;
  /** Position among the bars of its system. */
  slot: number;
  left: number;
  start: number;
  right: number;
  /** Matching beats and x positions, both increasing. The last pair is where the bar ends. */
  beats: number[];
  xs: number[];
}

/** Maps performed beats to places on the engraved sheet and back. */
export class SheetTimeline {
  /** By performed measure index. Null for a bar the engraver did not print. */
  readonly measures: (PlacedMeasure | null)[];
  private readonly bySource = new Map<string, number[]>();

  constructor(
    private readonly score: Score,
    sheet: EngravedSheet,
    times: ReadonlyMap<string, number>,
  ) {
    const offsets = new Map(times);
    for (const note of score.notes) {
      if (note.grace) offsets.delete(note.sourceId);
      else offsets.set(note.sourceId, note.onset - score.measures[note.measure].onset);
    }
    const printed = new Map<string, Omit<PlacedMeasure, "beats"> & { offsets: number[] }>();
    sheet.systems.forEach((system, systemIndex) => {
      const anchors = anchorsOf(system.measures, [
        ...Object.entries(system.heads).map(([id, head]) => ({ x: head.x, beat: offsets.get(id) })),
        ...Object.entries(system.rests).map(([id, x]) => ({ x, beat: offsets.get(id) })),
      ]);
      system.measures.forEach((measure, slot) => {
        printed.set(measure.id, {
          system: systemIndex,
          slot,
          left: measure.left,
          start: measure.start,
          right: measure.right,
          ...anchors[slot],
        });
      });
    });

    this.measures = score.measures.map((measure) => {
      const place = printed.get(measure.sourceId);
      if (!place) return null;
      const beats = place.offsets.map((offset) => measure.onset + offset);
      const xs = [...place.xs];
      // Without a note on the first beat the bar still starts somewhere: just inside its barline.
      if (!beats.length || beats[0] > measure.onset + BEAT_EPSILON) {
        beats.unshift(measure.onset);
        xs.unshift(Math.min(place.start + sheet.space, xs[0] ?? Infinity));
      }
      return { ...place, beats, xs };
    });
    this.measures.forEach((place, index) => {
      if (!place) return;
      const { onset, length } = score.measures[index];
      const next = this.measures[index + 1];
      // Glide on into the next bar when it stands right there, otherwise run out at the barline.
      const flowsOn = next && next.system === place.system && next.slot === place.slot + 1;
      const last = place.xs[place.xs.length - 1];
      while (place.beats.length > 1 && place.beats[place.beats.length - 1] >= onset + length) {
        place.beats.pop();
        place.xs.pop();
      }
      place.beats.push(onset + length);
      place.xs.push(Math.max(last, flowsOn ? next.xs[0] : place.right));
    });

    for (const { sourceId, index } of score.measures) {
      const indexes = this.bySource.get(sourceId);
      if (indexes) indexes.push(index);
      else this.bySource.set(sourceId, [index]);
    }
  }

  at(beat: number): SheetPosition | null {
    const measure = measureIndexAt(this.score, beat);
    const place = this.measures[measure];
    if (!place) return null;
    const { beats, xs } = place;
    let i = 1;
    while (i < beats.length - 1 && beats[i] <= beat) i++;
    const progress = (beat - beats[i - 1]) / (beats[i] - beats[i - 1]);
    const x = xs[i - 1] + (xs[i] - xs[i - 1]) * Math.min(1, Math.max(0, progress));
    return { system: place.system, x, measure };
  }

  /** The performed moment nearest to `x` in a performed measure. */
  beatNear(measure: number, x: number): number {
    const place = this.measures[measure];
    if (!place) return this.score.measures[measure].onset;
    let best = 0;
    for (let i = 1; i < place.xs.length - 1; i++)
      if (Math.abs(place.xs[i] - x) < Math.abs(place.xs[best] - x)) best = i;
    return place.beats[best];
  }

  /** The time through a printed bar that belongs to where the learner is: same pass, else first. */
  performedMeasure(sourceId: string, currentMeasure: number): number | null {
    const candidates = this.bySource.get(sourceId);
    if (!candidates) return null;
    const pass = this.score.measures[currentMeasure]?.pass ?? 1;
    return candidates.find((i) => this.score.measures[i].pass === pass) ?? candidates[0];
  }

  /** The shortest stretch of playing that runs from one printed bar to the other. */
  performedRange(sourceA: string, sourceB: string): [number, number] | null {
    const [as, bs] = [this.bySource.get(sourceA), this.bySource.get(sourceB)];
    if (!as || !bs) return null;
    const written = (i: number) => this.score.measures[i].sourceIndex;
    const [starts, ends] = written(as[0]) <= written(bs[0]) ? [as, bs] : [bs, as];
    let best: [number, number] | null = null;
    for (const start of starts) {
      const end = ends.find((i) => i >= start);
      if (end !== undefined && (!best || end - start < best[1] - best[0])) best = [start, end];
    }
    return best;
  }
}

/** For each bar of a system, its moments from left to right with one x per moment. */
function anchorsOf(measures: EngravedMeasure[], marks: { x: number; beat: number | undefined }[]) {
  const found = measures.map(() => new Map<number, number[]>());
  for (const { x, beat } of marks) {
    if (beat === undefined) continue;
    const slot = measures.findIndex((measure) => x >= measure.left && x < measure.right);
    if (slot < 0) continue;
    const key = Math.round(beat / BEAT_EPSILON) * BEAT_EPSILON;
    found[slot].set(key, [...(found[slot].get(key) ?? []), x]);
  }
  return found.map((moments) => {
    const offsets: number[] = [];
    const xs: number[] = [];
    for (const [beat, places] of [...moments].sort(([a], [b]) => a - b)) {
      // Seconds and second voices push some heads aside; the median stays on the common column.
      const x = places.sort((a, b) => a - b)[Math.floor((places.length - 1) / 2)];
      if (xs.length && x <= xs[xs.length - 1]) continue;
      offsets.push(beat);
      xs.push(x);
    }
    return { offsets, xs };
  });
}
