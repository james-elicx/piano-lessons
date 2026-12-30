import { firstPulse, pulseOf, QUARTER, type Bar, type HandIndex } from "./units.ts";

/** One hand's notes struck at one moment. */
export interface OnsetGroup {
  hand: HandIndex;
  /** Unquantised position in units. */
  at: number;
  /** Groups of both hands struck together share this number. */
  moment: number;
}

export interface QuantiseOptions {
  /** Expected timing error in units at a given position. */
  spread: (at: number) => number;
  /** Notated files may really have triplets and sixteenths in one hand at once. */
  allowMixed: boolean;
}

interface Grid {
  slots: number[];
  /** How hard this rhythm is to read. */
  cost: number;
  triplet: boolean;
}

const every = (step: number, length: number) =>
  Array.from({ length: Math.ceil(length / step) }, (_, i) => i * step);

function gridsFor(length: number, allowMixed: boolean): Grid[] {
  const grid = (slots: number[], cost: number, triplet = false): Grid => ({ slots, cost, triplet });
  // A stretch cut short by a barline has no room for a whole triplet.
  const mixed = allowMixed
    ? [
        grid(
          every(1, length).filter((slot) => slot % 3 === 0 || slot % 4 === 0),
          12,
        ),
      ]
    : [];
  if (length === 36)
    return [
      grid([0], 0),
      grid([0, 12, 24], 0.5),
      grid(every(6, length), 1.6),
      grid(every(3, length), 6),
      grid(every(4, length), 7, true),
      ...mixed,
    ];
  if (length === QUARTER)
    return [
      grid([0], 0),
      grid([0, 12], 0.6),
      grid([0, 6, 12, 18], 1.7),
      grid([0, 8, 16], 1.9, true),
      grid(every(4, length), 7, true),
      grid(every(3, length), 7),
      ...mixed,
    ];
  return [
    grid([0], 0),
    grid(every(6, length), 1),
    grid(every(3, length), 4),
    ...(length === 12 ? [grid([0, 4, 8], 3, true), ...mixed] : []),
  ];
}

export function pulses(bars: readonly Bar[]): { start: number; length: number }[] {
  const result: { start: number; length: number }[] = [];
  for (const bar of bars) {
    const size = pulseOf(bar);
    const lead = firstPulse(bar);
    if (lead) result.push({ start: bar.start, length: lead });
    for (let at = lead; at < bar.length; at += size)
      result.push({ start: bar.start + at, length: Math.min(size, bar.length - at) });
  }
  return result;
}

/** Two moments on one slot: a rolled chord if they are close, otherwise a lost rhythm. */
const COLLISION = 8;
const ROLLED = 2;
const OUT_OF_STEP = 4;
const MIXED_HANDS = 2.5;
const CHANGE_FAMILY = 0.5;
/** One stray note must not decide the rhythm of its whole beat. */
const WORST_MISS = 14;

interface Reading {
  cost: number;
  positions: number[];
  triplet: boolean;
  plain: boolean;
  startsAtZero: boolean;
  spills: boolean;
}

function readings(groups: OnsetGroup[], start: number, length: number, options: QuantiseOptions) {
  const grids = groups.length
    ? gridsFor(length, options.allowMixed)
    : gridsFor(length, false).slice(0, 1);
  return grids.map((grid): Reading => {
    let cost = grid.cost;
    const positions = groups.map((group) => {
      const at = group.at - start;
      let best = length;
      for (const slot of grid.slots) if (Math.abs(slot - at) < Math.abs(best - at)) best = slot;
      cost += Math.min(WORST_MISS, ((best - at) / options.spread(group.at)) ** 2 / 2);
      return best;
    });
    for (let i = 1; i < positions.length; i++)
      if (positions[i] === positions[i - 1]) {
        const { at } = groups[i];
        cost += at - groups[i - 1].at < options.spread(at) * 2.8 ? ROLLED : COLLISION;
      }
    return {
      cost,
      positions,
      triplet: grid.triplet,
      plain: positions.every((slot) => slot === 0 || slot === length),
      startsAtZero: positions[0] === 0,
      spills: positions.at(-1) === length,
    };
  });
}

/**
 * Chooses a rhythm for every beat of each hand and returns the written position of each group.
 * The two hands and neighbouring beats are weighed together, so chords stay together and the piece
 * does not flicker between triplets and sixteenths. `groups` must be sorted by `at`.
 */
export function quantise(
  groups: readonly OnsetGroup[],
  bars: readonly Bar[],
  options: QuantiseOptions,
): { positions: number[]; cost: number } {
  interface State {
    cost: number;
    pair: [Reading, Reading];
    previous: State | null;
  }
  const blocks = pulses(bars);
  const members = blocks.map((): [number[], number[]] => [[], []]);
  let block = 0;
  groups.forEach((group, index) => {
    while (block + 1 < blocks.length && blocks[block + 1].start <= group.at) block++;
    members[block][group.hand].push(index);
  });

  let states: State[] = [];
  blocks.forEach(({ start, length }, b) => {
    const [right, left] = members[b].map((indexes) =>
      readings(
        indexes.map((i) => groups[i]),
        start,
        length,
        options,
      ),
    );
    const shared: [number, number][] = [];
    members[b][0].forEach((i, r) =>
      members[b][1].forEach((j, l) => {
        if (groups[i].moment === groups[j].moment) shared.push([r, l]);
      }),
    );
    const next: State[] = [];
    for (const r of right)
      for (const l of left) {
        let cost = r.cost + l.cost;
        for (const [i, j] of shared) if (r.positions[i] !== l.positions[j]) cost += OUT_OF_STEP;
        if (r.triplet !== l.triplet && !r.plain && !l.plain) cost += MIXED_HANDS;
        const pair: [Reading, Reading] = [r, l];
        let best: State | null = null;
        let bestCost = states.length ? Infinity : 0;
        for (const state of states) {
          let step = state.cost;
          for (const hand of [0, 1] as const) {
            const before = state.pair[hand];
            const now = pair[hand];
            if (before.spills && now.startsAtZero) step += COLLISION;
            if (before.triplet !== now.triplet && !before.plain && !now.plain)
              step += CHANGE_FAMILY;
          }
          if (step < bestCost) {
            bestCost = step;
            best = state;
          }
        }
        next.push({ cost: cost + bestCost, pair, previous: best });
      }
    states = next;
  });

  let state: State | null = states.reduce((a, b) => (b.cost < a.cost ? b : a));
  const cost = state.cost;
  const positions = groups.map(() => 0);
  for (let b = blocks.length - 1; b >= 0 && state; b--, state = state.previous)
    for (const hand of [0, 1] as const)
      members[b][hand].forEach((group, i) => {
        positions[group] = blocks[b].start + state!.pair[hand].positions[i];
      });
  return { positions, cost };
}
