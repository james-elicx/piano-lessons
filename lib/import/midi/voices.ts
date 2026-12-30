import { QUARTER } from "./units.ts";

/** A note with a written start. Its end is still as played, in units. */
export interface StartedNote {
  start: number;
  /** Unquantised start, to tell a grace note from a rolled chord. */
  playedStart: number;
  playedEnd: number;
  midi: number;
  velocity: number;
}

export interface VoiceChord<Head> {
  start: number;
  end: number;
  heads: Head[];
  graces?: Head[];
  staccato?: boolean;
}

export interface VoiceOptions {
  /** The last barline. */
  pieceEnd: number;
  /** Keep written lengths as they are. Otherwise lengths are the player's touch and get tidied. */
  exact: boolean;
  /** The half beat that a position is in. A barline can cut it short. */
  halfBeat: (at: number) => { from: number; to: number };
  /** Start of the felt beat after a position. */
  nextBeat: (at: number) => number;
  /** Shorter than this, in units, is a grace note when it cannot have a place of its own. */
  graceLength: number;
}

interface Sized extends StartedNote {
  end: number;
}

interface Struck {
  start: number;
  notes: Sized[];
  graces: StartedNote[];
  staccato: boolean;
}

/** Splits one hand into at most two voices, the upper one first, neither overlapping itself. */
export function separateVoices(
  notes: StartedNote[],
  options: VoiceOptions,
): [VoiceChord<StartedNote>[], VoiceChord<StartedNote>[]] {
  const struck = giveLengths(gather(notes, options), options);
  const upper: VoiceChord<StartedNote>[] = [];
  const lower: VoiceChord<StartedNote>[] = [];
  for (const passage of overlappingPassages(struck)) {
    const lines = twoLines(passage);
    const height = (line: VoiceChord<StartedNote>[]) => {
      const pitches = line.flatMap((chord) => chord.heads.map((head) => head.midi));
      return pitches.reduce((a, b) => a + b, 0) / pitches.length;
    };
    const flip = lines[1].length > 0 && height(lines[1]) > height(lines[0]);
    upper.push(...lines[flip ? 1 : 0]);
    lower.push(...lines[flip ? 0 : 1]);
  }
  for (const line of [upper, lower]) tidyBeats(line, options);
  return [upper, lower];
}

/** Groups notes by written start, turning notes too quick for a place of their own into graces. */
function gather(notes: StartedNote[], options: VoiceOptions): Struck[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.playedStart - b.playedStart);
  const groups: Struck[] = [];
  for (const note of sorted) {
    const group = groups.at(-1);
    if (group?.start === note.start) group.notes.push({ ...note, end: 0 });
    else
      groups.push({ start: note.start, notes: [{ ...note, end: 0 }], graces: [], staccato: false });
  }
  for (const group of groups) {
    const arrival = Math.max(...group.notes.map((note) => note.playedStart));
    const isGrace = (note: StartedNote) =>
      arrival - note.playedStart > options.graceLength / 4 &&
      note.playedEnd - note.playedStart <= options.graceLength &&
      note.playedEnd <= arrival + options.graceLength / 2;
    group.graces = group.notes.filter(isGrace);
    const byPitch = new Map<number, Sized>();
    for (const note of group.notes.filter((n) => !isGrace(n))) {
      const twin = byPitch.get(note.midi);
      if (!twin || note.playedEnd > twin.playedEnd) byPitch.set(note.midi, note);
    }
    group.notes = [...byPitch.values()].sort((a, b) => a.midi - b.midi);
  }
  return groups;
}

function giveLengths(groups: Struck[], options: VoiceOptions): Struck[] {
  // Going backwards, `struckAgain` knows when each key is next needed.
  const struckAgain = new Map<number, number>();
  for (let i = groups.length - 1; i >= 0; i--) {
    const group = groups[i];
    const next = groups[i + 1]?.start ?? Infinity;
    const afterNext = groups[i + 2]?.start ?? next + QUARTER;
    if (options.exact)
      for (const note of group.notes) note.end = writtenEnd(note, group.start, next, options);
    else tidyLengths(group, next, afterNext, options);
    for (const note of group.notes) {
      note.end = Math.min(note.end, struckAgain.get(note.midi) ?? options.pieceEnd);
      struckAgain.set(note.midi, group.start);
    }
  }
  return groups;
}

const LENGTHS = [3, 4, 6, 8, 9, 12, 16, 18, 24, 32, 36, 48, 72, 96, 144, 192];

const onGrid = (at: number) => {
  const nearest = Math.round(at);
  return Math.abs(at - nearest) < 0.26 && (nearest % 3 === 0 || nearest % 4 === 0) ? nearest : null;
};

/** Notation programs often release notes a little early, so round a shortened note back up. */
function writtenEnd(note: StartedNote, start: number, next: number, options: VoiceOptions): number {
  const length = note.playedEnd - note.playedStart;
  const end = start + length;
  const exact = onGrid(end);
  if (exact !== null && exact > start && (exact % 6 === 0 || exact % 8 === 0 || exact === next))
    return exact;
  if (length <= next - start && length >= (next - start) * 0.8) return next;
  const rounded = LENGTHS.find((value) => value >= length - 0.26 && length >= value * 0.8);
  if (rounded) return start + rounded;
  const beat = options.nextBeat(end - 0.26);
  return beat - end < QUARTER / 4 ? beat : start + Math.max(3, Math.round(length / 6) * 6);
}

/** Decides what a player meant: held under other notes, joined to the next one, or let go. */
function tidyLengths(group: Struck, next: number, afterNext: number, options: VoiceOptions) {
  const held = group.notes.filter(
    (note) =>
      note.playedEnd >= next + (afterNext - next) * 0.55 &&
      note.playedEnd - next >= QUARTER / 2 &&
      note.playedEnd - group.start >= QUARTER * 0.9,
  );
  // A hand holding everything through is using the keys as a pedal; one held line is enough.
  const heldEnd = held.length ? Math.max(...held.map((note) => note.playedEnd)) : 0;
  const rest = group.notes.filter((note) => !held.includes(note));
  for (const note of held) note.end = roundToBeat(heldEnd, group.start, options);
  if (!rest.length) return;

  const released = Math.max(...rest.map((note) => note.playedEnd));
  const gap = next - group.start;
  const share = (released - group.start) / gap;
  const onBeat = group.start === options.nextBeat(group.start - 1);
  let end = next;
  if (gap > QUARTER ? share < 0.6 || next - released >= QUARTER : share < 0.45) {
    if (gap <= QUARTER / 2 || (gap <= QUARTER && onBeat)) group.staccato = share < 0.4;
    else if (gap <= QUARTER) {
      const half = QUARTER / 2;
      end = (Math.floor(Math.max(released, group.start + 1) / half) + 1) * half;
    } else {
      end = options.nextBeat(Math.max(released - QUARTER / 6, group.start));
      if (next - end < QUARTER / 2) end = next;
    }
    end = Math.min(end, next);
  }
  for (const note of rest) note.end = end;
}

function roundToBeat(end: number, start: number, options: VoiceOptions) {
  const after = options.nextBeat(end);
  const before = options.nextBeat(end - QUARTER);
  // Held notes are let go early more often than late.
  const chosen = end - before < (after - before) * 0.3 ? before : after;
  return chosen > start ? chosen : after;
}

/** Cuts the hand into passages between moments when no key is held. */
function overlappingPassages(groups: Struck[]): Struck[][] {
  const passages: Struck[][] = [];
  let until = -1;
  for (const group of groups) {
    if (group.start >= until) passages.push([]);
    if (!group.notes.length) continue;
    passages.at(-1)!.push(group);
    until = Math.max(until, ...group.notes.map((note) => note.end));
  }
  return passages.filter((passage) => passage.length > 0);
}

function twoLines(passage: Struck[]): [VoiceChord<StartedNote>[], VoiceChord<StartedNote>[]] {
  const lines: [VoiceChord<StartedNote>[], VoiceChord<StartedNote>[]] = [[], []];
  const chord = (group: Struck, notes: Sized[]): VoiceChord<StartedNote> => ({
    start: group.start,
    end: Math.max(...notes.map((note) => note.end)),
    heads: notes,
    ...(group.staccato && { staccato: true }),
  });
  const busy = (line: number, at: number) => (lines[line].at(-1)?.end ?? -1) > at;

  for (const group of passage) {
    const longest = Math.max(...group.notes.map((note) => note.end));
    const long = group.notes.filter((note) => note.end === longest);
    const short = group.notes.filter((note) => note.end !== longest);
    if (busy(0, group.start) && busy(1, group.start)) {
      // Two hands' worth of held notes in one hand: let go of the one played last.
      const [a, b] = [lines[0].at(-1)!, lines[1].at(-1)!];
      const release = a.start > b.start || (a.start === b.start && a.end < b.end) ? a : b;
      release.end = group.start;
    }
    const free = busy(0, group.start) ? 1 : 0;
    if (short.length && !busy(0, group.start) && !busy(1, group.start)) {
      lines[0].push(chord(group, long));
      lines[1].push(chord(group, short));
      if (group.graces.length) lines[1].at(-1)!.graces = group.graces;
    } else {
      lines[free].push(chord(group, group.notes));
      if (group.graces.length) lines[free].at(-1)!.graces = group.graces;
    }
  }
  return lines;
}

/**
 * Half a beat of one voice is either in twos or in threes. Moves the odd edge so that every half
 * beat can be written.
 */
function tidyBeats(line: VoiceChord<StartedNote>[], options: VoiceOptions) {
  for (let i = 0; i < line.length;) {
    const { from, to } = options.halfBeat(line[i].start);
    let j = i;
    while (j < line.length && line[j].start < to) j++;
    const starts = line.slice(i, j).map((chord) => chord.start - from);
    const { triplet, straight } = division(starts);
    if (triplet && straight)
      for (let k = i; k < j; k++) {
        const step = triplet >= straight ? 4 : 3;
        line[k].start = from + Math.round((line[k].start - from) / step) * step;
      }
    i = j;
  }
  for (let i = 0; i < line.length; i++) {
    const chord = line[i];
    const next = line[i + 1];
    if (next && next.start <= chord.start) {
      chord.heads = [...chord.heads, ...next.heads].sort((a, b) => a.midi - b.midi);
      chord.end = Math.max(chord.end, next.end);
      line.splice(i + 1, 1);
      i--;
      continue;
    }
    if (next) chord.end = Math.min(chord.end, next.start);
  }
  // Ends follow the rhythm that the starts around them have set.
  const starts = new Set(line.map((chord) => chord.start));
  for (const [i, chord] of line.entries()) {
    const { from, to } = options.halfBeat(chord.end);
    const whole = to - from === QUARTER / 2;
    const offset = chord.end - from;
    if (offset === 0 || starts.has(chord.end)) continue;
    const { triplet, straight } = division(
      [3, 4, 6, 8, 9].filter((other) => starts.has(from + other)),
    );
    const fits = triplet
      ? offset % 4 === 0
      : offset % 3 === 0 || (!straight && whole && options.exact && offset % 4 === 0);
    if (!fits) chord.end = Math.min(options.nextBeat(chord.end), line[i + 1]?.start ?? Infinity);
  }
}

/** Within half a beat, 4 and 8 belong to triplets; 3, 6 and 9 to halves and quarters of it. */
const division = (offsets: number[]) => ({
  triplet: offsets.filter((offset) => offset % 3 !== 0).length,
  straight: offsets.filter((offset) => offset % 3 === 0 && offset !== 0).length,
});
