import { firstPulse, isCompound, pulseOf, QUARTER, type Bar } from "./units.ts";

/** Anything that can be written: a chord with a start and an end, in units from the piece start. */
export interface Timed {
  start: number;
  end: number;
}

/** One printed symbol. A sound longer than one symbol becomes several, tied. */
export interface Symbol<Chord extends Timed> {
  /** Position within the bar. */
  start: number;
  length: number;
  type: string;
  dots: number;
  /** Missing for a rest. */
  chord?: Chord;
  tieStop: boolean;
  tieStart: boolean;
  triplet?: { start: boolean; stop: boolean; bracket: boolean; normalType: string };
  beams: string[];
  wholeBarRest?: boolean;
}

const TYPES: Record<number, string> = {
  96: "whole",
  48: "half",
  24: "quarter",
  12: "eighth",
  6: "16th",
  3: "32nd",
};
const BEAMS: Record<string, number> = { eighth: 1, "16th": 2, "32nd": 3 };

/** A plain or dotted value: how long its undotted note is. Null when no single symbol fits. */
function noteValue(length: number): { base: number; dots: number } | null {
  if (TYPES[length]) return { base: length, dots: 0 };
  const base = (length * 2) / 3;
  return TYPES[base] && base > 3 ? { base, dots: 1 } : null;
}

type Metre = "simple" | "three" | "compound" | "free";

function metreOf(bar: Bar): Metre {
  if (isCompound(bar)) return "compound";
  if (bar.beatType >= 8) return "free";
  return bar.beats % 2 === 1 && bar.beatType === 4 ? "three" : "simple";
}

/** Whether one symbol from `start` to `end` keeps the beats of the bar visible. */
function readable(start: number, end: number, metre: Metre, rest: boolean): boolean {
  const length = end - start;
  const value = noteValue(length);
  if (!value) return false;
  const { base, dots } = value;
  const crosses = (step: number) => Math.floor(start / step) !== Math.floor((end - 1) / step);
  if (metre === "compound") {
    if (length >= 36) return dots === 1 && start % length === 0;
    if (crosses(36)) return false;
    const offset = start % 36;
    if (rest) return dots === 0 && (length === 24 ? offset === 0 : offset % length === 0);
    if (length === 24) return offset % 12 === 0;
    if (length === 18) return offset % 18 === 0;
    return offset % Math.min(6, base) === 0 && !(dots && offset % 12 !== 0);
  }
  if (rest) return dots === 0 && start % length === 0 && !(metre === "three" && length > QUARTER);
  if (start % (base / 2) !== 0) return false;
  if (metre === "free") return base <= 12 ? !crosses(12) || start % 6 === 0 : start % 12 === 0;
  if (metre === "three" && base >= QUARTER) return true;
  return !crosses(base * 2) || (base * 2) % 96 === 0;
}

function boundaryStrength(at: number, metre: Metre) {
  const steps =
    metre === "compound" ? [72, 36, 12, 6] : metre === "simple" ? [48, 24, 12, 6] : [24, 12, 6];
  const index = steps.findIndex((step) => at % step === 0);
  return index < 0 ? 0 : steps.length - index;
}

/** Cuts a length into readable symbols at the strongest beats inside it. */
function divide(start: number, end: number, metre: Metre, rest: boolean): [number, number][] {
  if (readable(start, end, metre, rest) || end - start <= 3) return [[start, end]];
  let cut = -1;
  let best = -1;
  const onBeat = start % QUARTER === 0;
  for (let at = Math.floor(start / 3) * 3 + 3; at < end; at += 3) {
    const strength = boundaryStrength(at, metre);
    if (strength > best || (strength === best && onBeat)) {
      best = strength;
      cut = at;
    }
  }
  return [...divide(start, cut, metre, rest), ...divide(cut, end, metre, rest)];
}

interface Span {
  start: number;
  length: number;
}

/** Finds the stretches of a bar that have to be written as triplets. */
function tripletSpans(edges: number[], bar: Bar, lead: number): Span[] {
  const spans: Span[] = [];
  const compound = isCompound(bar);
  const beat = compound || bar.beatType >= 8 ? QUARTER / 2 : QUARTER;
  const inside = (start: number, length: number) =>
    edges.map((edge) => edge - start).filter((edge) => edge > 0 && edge < length);
  const addHalves = (from: number, to: number) => {
    for (let half = from; half + QUARTER / 2 <= to; half += QUARTER / 2)
      if (inside(half, QUARTER / 2).some((edge) => edge % 3 !== 0))
        spans.push({ start: half, length: QUARTER / 2 });
  };
  // What comes before the first full beat of an upbeat, then beat by beat.
  addHalves(lead % (QUARTER / 2), lead);
  for (let at = lead; at < bar.length; at += beat) {
    const pair = inside(at, QUARTER * 2);
    const wide =
      !compound &&
      (at - lead) % (QUARTER * 2) === 0 &&
      at + QUARTER * 2 <= bar.length &&
      pair.length > 0 &&
      pair.every((edge) => edge % 16 === 0);
    if (wide) {
      spans.push({ start: at, length: QUARTER * 2 });
      at += QUARTER * 2 - beat;
      continue;
    }
    const edgesHere = inside(at, beat);
    if (edgesHere.every((edge) => edge % 3 === 0)) continue;
    if (at + beat <= bar.length && edgesHere.every((edge) => edge % 4 === 0 && edge !== 12))
      spans.push({ start: at, length: beat });
    else addHalves(at, Math.min(at + beat, bar.length));
  }
  return spans;
}

/** Writes one voice of one bar. The symbols always fill the bar exactly. */
export function writeBar<Chord extends Timed>(chords: readonly Chord[], bar: Bar): Symbol<Chord>[] {
  const barEnd = bar.start + bar.length;
  const heard = chords.filter((chord) => chord.end > bar.start && chord.start < barEnd);
  if (!heard.length)
    return [
      {
        start: 0,
        length: bar.length,
        type: "whole",
        dots: 0,
        tieStart: false,
        tieStop: false,
        beams: [],
        wholeBarRest: true,
      },
    ];

  const stretches: { start: number; end: number; chord?: Chord }[] = [];
  let filled = 0;
  for (const chord of heard) {
    const start = Math.max(0, chord.start - bar.start);
    const end = Math.min(bar.length, chord.end - bar.start);
    if (start > filled) stretches.push({ start: filled, end: start });
    stretches.push({ start, end, chord });
    filled = end;
  }
  if (filled < bar.length) stretches.push({ start: filled, end: bar.length });

  const full = (bar.beats * 4 * QUARTER) / bar.beatType;
  const shift = bar.implicit && bar.start === 0 ? full - bar.length : 0;
  const spans = tripletSpans(
    stretches.map((stretch) => stretch.start),
    bar,
    firstPulse(bar),
  );
  const metre = metreOf(bar);

  const symbols: Symbol<Chord>[] = [];
  const add = (stretch: (typeof stretches)[number], start: number, end: number, span?: Span) => {
    const { chord } = stretch;
    // Three in the time of two: inside a triplet, lengths look half as long again.
    const scale = span ? 1.5 : 1;
    const origin = span ? span.start : -shift;
    const pieces = divide(
      (start - origin) * scale,
      (end - origin) * scale,
      span ? (span.length > QUARTER ? "three" : "compound") : metre,
      !chord,
    );
    for (const [from, to] of pieces) {
      const { base, dots } = noteValue(to - from)!;
      const at = from / scale + origin;
      const length = (to - from) / scale;
      symbols.push({
        start: at,
        length,
        type: TYPES[base],
        dots,
        chord,
        tieStop: !!chord && bar.start + at > chord.start,
        tieStart: !!chord && bar.start + at + length < chord.end,
        beams: [],
        ...(span && {
          triplet: {
            start: at === span.start,
            stop: at + length === span.start + span.length,
            bracket: true,
            normalType: TYPES[span.length / 2],
          },
        }),
      });
    }
  };
  for (const stretch of stretches) {
    let at = stretch.start;
    for (const span of spans) {
      const spanEnd = span.start + span.length;
      if (spanEnd <= at || span.start >= stretch.end) continue;
      if (span.start > at) add(stretch, at, span.start);
      at = Math.max(at, span.start);
      add(stretch, at, Math.min(stretch.end, spanEnd), span);
      at = Math.min(stretch.end, spanEnd);
    }
    if (at < stretch.end) add(stretch, at, stretch.end);
  }
  beam(symbols, bar, spans, shift);
  return symbols;
}

/** Joins short notes beat by beat, or by half bar when a 4/4 half bar is all eighths. */
function beam<Chord extends Timed>(
  symbols: Symbol<Chord>[],
  bar: Bar,
  spans: Span[],
  shift: number,
) {
  const half = QUARTER * 2;
  const allEighths = (window: number) =>
    symbols
      .filter((s) => Math.floor((s.start + shift) / half) === window)
      .every((s) => s.chord && s.type === "eighth" && !s.dots && !s.triplet);
  const byHalf = bar.beatType === 4 && bar.beats % 4 === 0;
  const windowOf = (symbol: Symbol<Chord>) => {
    const span = spans.findIndex(
      (s) => symbol.start >= s.start && symbol.start < s.start + s.length,
    );
    if (span >= 0) return `t${span}`;
    const at = symbol.start + shift;
    if (byHalf && allEighths(Math.floor(at / half))) return `h${Math.floor(at / half)}`;
    return `b${Math.floor(at / pulseOf(bar) / (bar.beatType >= 8 && !isCompound(bar) ? 2 : 1))}`;
  };

  let group: Symbol<Chord>[] = [];
  let window = "";
  const close = () => {
    if (group.length > 1) joinBeams(group);
    group = [];
  };
  for (const symbol of symbols) {
    const here = windowOf(symbol);
    if (here !== window) close();
    window = here;
    if (symbol.chord && BEAMS[symbol.type]) group.push(symbol);
    else close();
  }
  close();

  for (const span of spans) {
    const members = symbols.filter(
      (s) => s.start >= span.start && s.start < span.start + span.length,
    );
    // A beam over exactly the three notes already shows the group.
    const beamed = members.every((s) => s.beams.length > 0);
    for (const member of members) if (member.triplet) member.triplet.bracket = !beamed;
  }
}

function joinBeams<Chord extends Timed>(group: Symbol<Chord>[]) {
  const depth = group.map((symbol) => BEAMS[symbol.type]);
  group.forEach((symbol, i) => {
    for (let level = 1; level <= depth[i]; level++) {
      const before = i > 0 && depth[i - 1] >= level;
      const after = i < group.length - 1 && depth[i + 1] >= level;
      if (before && after) symbol.beams.push("continue");
      else if (after) symbol.beams.push("begin");
      else if (before) symbol.beams.push("end");
      else symbol.beams.push(i === 0 ? "forward hook" : "backward hook");
    }
  });
}
