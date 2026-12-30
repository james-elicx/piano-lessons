import type {
  ImportWarning,
  KeySignature,
  PerformedMeasure,
  ScoreNote,
  TempoMark,
  TimeSignature,
} from "@/lib/score/types";
import { pulseLength } from "@/lib/score/time";
import { playOrder } from "./order";
import type { WrittenMeasure, WrittenNote, WrittenPiece } from "./written";

const DEFAULT_BPM = 90;

/** A struck note on the performed timeline, still in ticks. */
interface Struck {
  written: WrittenNote;
  pass: number;
  measure: number;
  start: number;
  end: number;
  grace: boolean;
  tiedIds: string[];
}

interface OpenTie {
  note: Struck;
  /** The last written note of the chain, to match voices and staves. */
  last: WrittenNote;
  source: number;
}

export interface Performance {
  notes: ScoreNote[];
  measures: PerformedMeasure[];
  tempos: TempoMark[];
  timeSignatures: TimeSignature[];
  keySignatures: KeySignature[];
  length: number;
  warnings: ImportWarning[];
}

export function perform(piece: WrittenPiece): Performance {
  const { measures: written, ticksPerQuarter } = piece;
  const beats = (ticks: number) => ticks / ticksPerQuarter;
  const { bars, problem } = playOrder(written);
  const warnings: ImportWarning[] = problem ? [{ code: "unsupported", message: problem }] : [];

  const measures: PerformedMeasure[] = [];
  const starts: number[] = [];
  const sections = sectionStarts(written);
  let start = 0;
  bars.forEach(({ source, pass }, index) => {
    const bar = written[source];
    const jumped = index > 0 && bars[index - 1].source !== source - 1;
    starts.push(start);
    measures.push({
      index,
      sourceIndex: source,
      sourceId: bar.sourceId,
      number: bar.number || String(source + 1),
      onset: beats(start),
      length: beats(bar.length),
      pass,
      ...(index === 0 || jumped || sections.has(source) ? { sectionStart: true } : {}),
    });
    start += bar.length;
  });

  const struck = strike(
    written,
    bars.map((bar, i) => ({ ...bar, start: starts[i] })),
    ticksPerQuarter,
  );
  const notes = onePerKey(struck)
    .map((note): ScoreNote => ({
      id: `${note.written.sourceId}@${note.pass}`,
      sourceId: note.written.sourceId,
      tiedIds: note.tiedIds,
      midi: note.written.midi,
      name: note.written.name,
      onset: beats(note.start),
      duration: beats(note.end - note.start),
      hand: note.written.hand,
      ...(note.written.finger ? { finger: note.written.finger, fingerSource: "score" } : {}),
      velocity: note.written.velocity,
      measure: note.measure,
      ...(note.grace ? { grace: true } : {}),
    }))
    .sort((a, b) => a.onset - b.onset || a.midi - b.midi);

  const timeSignatures = signatures(written, bars, starts, beats);
  const tempos = tempoMarks(piece, bars, starts, timeSignatures[0], warnings);
  const oddBars = oddLengths(written);
  if (oddBars.length)
    warnings.push({
      code: "bar-length",
      message: `${oddBars.length > 1 ? "Bars" : "Bar"} ${listBars(oddBars)} ${oddBars.length > 1 ? "do" : "does"} not add up to the time signature, so check the rhythm there.`,
    });
  if (piece.outOfRange)
    warnings.push({
      code: "out-of-range",
      message: `${piece.outOfRange > 1 ? `${piece.outOfRange} notes are` : "1 note is"} outside the 88 keys of a piano and left out.`,
    });

  return {
    notes,
    measures,
    tempos,
    timeSignatures,
    keySignatures: keys(written, bars, starts, beats),
    length: beats(start),
    warnings,
  };
}

/** Lays the written notes on the performed timeline and joins ties. */
function strike(
  written: WrittenMeasure[],
  bars: { source: number; pass: number; start: number }[],
  ticksPerQuarter: number,
): Struck[] {
  const struck: Struck[] = [];
  const open = new Map<number, OpenTie[]>();
  const slack = ticksPerQuarter / 32;

  bars.forEach(({ source, pass, start }, measure) => {
    for (const note of written[source].notes) {
      const onset = Math.max(0, start + note.tick);
      const end = onset + note.duration;
      const waiting = open.get(note.midi) ?? [];
      const held = note.tieStop
        ? closestTie(waiting, note, onset, source, slack, ticksPerQuarter)
        : undefined;
      if (held) {
        waiting.splice(waiting.indexOf(held), 1);
        extend(held.note, note, pass, measure, onset, end);
        if (note.tieStart) waiting.push({ note: held.note, last: note, source });
      } else {
        const fresh: Struck = {
          written: note,
          pass,
          measure,
          start: onset,
          end,
          grace: note.grace,
          tiedIds: [],
        };
        struck.push(fresh);
        if (note.tieStart) waiting.push({ note: fresh, last: note, source });
      }
      if (waiting.length) open.set(note.midi, waiting);
      else open.delete(note.midi);
    }
  });
  return struck;
}

function extend(
  held: Struck,
  note: WrittenNote,
  pass: number,
  measure: number,
  onset: number,
  end: number,
): void {
  if (held.grace && !note.grace) {
    // A grace note tied to its main note is one key press: the main note, on the beat.
    held.tiedIds.unshift(held.written.sourceId);
    Object.assign(held, { written: note, pass, measure, start: onset, end, grace: false });
    return;
  }
  held.end = Math.max(held.end, end);
  held.tiedIds.push(note.sourceId);
}

function closestTie(
  waiting: OpenTie[],
  note: WrittenNote,
  onset: number,
  source: number,
  slack: number,
  ticksPerQuarter: number,
): OpenTie | undefined {
  let best: OpenTie | undefined;
  let bestScore = -1;
  for (const tie of waiting) {
    const gap = onset - tie.note.end;
    if (tie.last.part !== note.part || gap < -slack || onset <= tie.note.start) continue;
    const touching = gap <= slack;
    // Rolled chords are written as short notes, each tied over the next ones to the full chord.
    const nearby = source - tie.source <= 1 && source >= tie.source && gap <= 4 * ticksPerQuarter;
    if (!touching && !nearby) continue;
    const score =
      (touching ? 4 : 0) +
      (tie.last.voice === note.voice ? 2 : 0) +
      (tie.last.staff === note.staff ? 1 : 0);
    if (score > bestScore) {
      best = tie;
      bestScore = score;
    }
  }
  return best;
}

/**
 * A hand can press a key once at a time. Voices that share a notehead become one note, and a key
 * that is struck again while held is let go first.
 */
function onePerKey(struck: Struck[]): Struck[] {
  const byKey = new Map<string, Struck[]>();
  for (const note of struck) {
    const key = `${note.written.hand}${note.written.midi}`;
    const list = byKey.get(key);
    if (list) list.push(note);
    else byKey.set(key, [note]);
  }
  const kept: Struck[] = [];
  for (const list of byKey.values()) {
    list.sort((a, b) => a.start - b.start || Number(a.grace) - Number(b.grace) || b.end - a.end);
    let last: Struck | undefined;
    for (const note of list) {
      if (last && note.start === last.start) {
        last.tiedIds.push(note.written.sourceId, ...note.tiedIds);
        last.end = Math.max(last.end, note.end);
        last.written.finger ??= note.written.finger;
        continue;
      }
      if (last && last.end > note.start) last.end = note.start;
      kept.push(note);
      last = note;
    }
  }
  return kept;
}

function sectionStarts(written: WrittenMeasure[]): Set<number> {
  const found = new Set<number>();
  let fifths: number | undefined;
  let time = "";
  written.forEach((bar, i) => {
    const before = written[i - 1];
    const newTime = bar.time ? `${bar.time.beats}/${bar.time.beatType}` : time;
    const newKey = bar.keys[0]?.fifths ?? fifths;
    if (
      bar.repeatStart ||
      bar.strongStart ||
      bar.rehearsal ||
      before?.strongEnd ||
      (before && before.repeatEnd !== null) ||
      newTime !== time ||
      newKey !== fifths
    )
      found.add(i);
    time = newTime;
    fifths = bar.keys.at(-1)?.fifths ?? fifths;
  });
  return found;
}

type Bars = { source: number }[];

/** Signatures in force on the performed timeline, so a jump back brings the old one back. */
function signatures(
  written: WrittenMeasure[],
  bars: Bars,
  starts: number[],
  beats: (ticks: number) => number,
): TimeSignature[] {
  const inForce: { beats: number; beatType: number }[] = [];
  let current = written.find((bar) => bar.time)?.time ?? { beats: 4, beatType: 4 };
  for (const bar of written) inForce.push((current = bar.time ?? current));
  const found: TimeSignature[] = [];
  bars.forEach(({ source }, i) => {
    const time = inForce[source];
    const last = found.at(-1);
    if (last?.beats !== time.beats || last.beatType !== time.beatType)
      found.push({ onset: beats(starts[i]), ...time });
  });
  return found;
}

function keys(
  written: WrittenMeasure[],
  bars: Bars,
  starts: number[],
  beats: (ticks: number) => number,
): KeySignature[] {
  const before: number[] = [];
  let current = 0;
  for (const bar of written) {
    before.push(current);
    current = bar.keys.at(-1)?.fifths ?? current;
  }
  const found: KeySignature[] = [];
  const add = (onset: number, fifths: number) => {
    const last = found.at(-1);
    if (last?.fifths === fifths) return;
    if (last?.onset === onset) last.fifths = fifths;
    else found.push({ onset, fifths });
  };
  bars.forEach(({ source }, i) => {
    if (written[source].keys[0]?.tick !== 0) add(beats(starts[i]), before[source]);
    for (const key of written[source].keys) add(beats(starts[i] + key.tick), key.fifths);
  });
  return found;
}

function tempoMarks(
  piece: WrittenPiece,
  bars: Bars,
  starts: number[],
  time: TimeSignature,
  warnings: ImportWarning[],
): TempoMark[] {
  const { measures: written, ticksPerQuarter, hasTempo } = piece;
  // A word counts dotted beats in 6/8, a number is already in quarters.
  const compound = pulseLength(time) === 1.5 && time.beatType === 8 ? 1.5 : 1;
  const usable = written.map((bar) =>
    bar.tempos
      .filter((tempo) => tempo.fromWords !== hasTempo)
      .map(({ tick, bpm }) => ({ tick, bpm: hasTempo ? bpm : bpm * compound })),
  );

  let opening = usable[0]?.[0]?.bpm;
  if (opening === undefined) {
    const word = written[0]?.tempos.find((tempo) => tempo.fromWords);
    opening = word ? word.bpm * compound : DEFAULT_BPM * compound;
    warnings.push({
      code: "tempo-assumed",
      message: `The music gives no starting speed, so ${Math.round(opening / compound)} beats per minute is assumed.`,
    });
  } else if (!hasTempo)
    warnings.push({
      code: "tempo-assumed",
      message: `The music gives its speed only in words, so ${Math.round(opening / compound)} beats per minute is assumed.`,
    });

  const before: number[] = [];
  let current = opening;
  for (const tempos of usable) {
    before.push(current);
    current = tempos.at(-1)?.bpm ?? current;
  }

  const found: TempoMark[] = [];
  const add = (tick: number, bpm: number) => {
    const onset = tick / ticksPerQuarter;
    const last = found.at(-1);
    if (last && last.onset >= onset) last.bpm = bpm;
    else if (last?.bpm !== bpm) found.push({ onset, bpm });
  };
  bars.forEach(({ source }, i) => {
    add(starts[i], before[source]);
    // A mark printed after the last note belongs to the next bar.
    for (const { tick, bpm } of usable[source])
      add(starts[i] + Math.min(tick, written[source].length), bpm);
  });
  return found;
}

/** Bars that are too short or too long without an ordinary reason, such as a pickup. */
function oddLengths(written: WrittenMeasure[]): string[] {
  const missing = written.map((bar) => (bar.nominal === null ? 0 : bar.nominal - bar.length));
  return written.flatMap((bar, i) => {
    if (bar.implicit || !missing[i] || i === 0 || i === written.length - 1) return [];
    const { nominal, length } = bar;
    // Two halves of one bar, split by a repeat sign or a double bar.
    const halves = [i - 1, i + 1].some((j) => written[j].length + length === nominal);
    const beforeRepeat =
      missing[i] > 0 &&
      (bar.repeatEnd !== null || bar.repeatStart || bar.strongEnd || bar.ending !== null);
    return halves || beforeRepeat ? [] : [bar.number || String(i + 1)];
  });
}

function listBars(numbers: string[]): string {
  const shown = numbers.slice(0, 5);
  if (numbers.length > 5) return `${shown.join(", ")} and ${numbers.length - 5} more`;
  return shown.length > 1
    ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`
    : shown[0];
}
