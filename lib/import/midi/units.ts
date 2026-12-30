/** Written time is counted in 24ths of a quarter note: a 32nd is 3, a triplet eighth is 8. */
export const QUARTER = 24;

export type HandIndex = 0 | 1;
export const RIGHT: HandIndex = 0;
export const LEFT: HandIndex = 1;

export interface PlayedNote {
  /** Position in quarter beats, not yet quantised. */
  onset: number;
  end: number;
  onsetSeconds: number;
  endSeconds: number;
  midi: number;
  velocity: number;
  /** `${track}:${channel}` */
  stream: string;
}

export interface Bar {
  /** Position in units from the start of the piece. */
  start: number;
  length: number;
  beats: number;
  beatType: number;
  /** Upbeat or a bar cut short by a repeat. */
  implicit?: boolean;
}

export const isCompound = ({ beats, beatType }: Pick<Bar, "beats" | "beatType">) =>
  beatType === 8 && beats % 3 === 0;

/** The felt beat: a quarter, a dotted quarter in 3/8, 6/8..., an eighth in 5/8, 7/8. */
export const pulseOf = (bar: Bar) => (isCompound(bar) ? 36 : bar.beatType >= 8 ? 12 : QUARTER);

/** An upbeat is counted back from its barline, so its first beat may be a short one. */
export const firstPulse = (bar: Bar) =>
  bar.implicit && bar.start === 0 ? bar.length % pulseOf(bar) : 0;

export const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 0;
};

/** Splits items (sorted by position) into groups no wider than `width`. */
export function cluster<T>(items: readonly T[], at: (item: T) => number, width: number): T[][] {
  const groups: T[][] = [];
  for (const item of items) {
    const group = groups.at(-1);
    if (group && at(item) - at(group[0]) <= width) group.push(item);
    else groups.push([item]);
  }
  return groups;
}
