import { beatWarp, guessBar, trackBeats, type Moment } from "./beats.ts";
import { chordsOf } from "./hands.ts";
import type { MidiFile } from "./parse.ts";
import { median, QUARTER, type Bar, type PlayedNote } from "./units.ts";

export type TimingKind =
  /** Exported from notation software: positions are already exact. */
  | "notated"
  /** Played along with the file's own beat. */
  | "to-the-beat"
  /** Played freely: the beat had to be worked out from the notes. */
  | "free";

export interface Timing {
  kind: TimingKind;
  notes: PlayedNote[];
  bars: Bar[];
  tempos: { at: number; bpm: number }[];
  /** Units of silence dropped from the start of the file. */
  skipped: number;
}

/** Places every note on a beat and works out the bars. */
export function readTiming(file: MidiFile): Timing {
  const notes = inSeconds(file);
  if (isNotated(file)) return onFileBeat(file, notes, "notated");

  const moments = chordsOf(notes);
  const shift = beatOffset(
    moments.map((group) => group[0].onset),
    file.tempos[0]?.bpm ?? 120,
  );
  if (shift !== null) {
    for (const note of notes) {
      note.onset = Math.max(0, note.onset - shift);
      note.end -= shift;
    }
    return onFileBeat(file, notes, "to-the-beat");
  }
  return onFoundBeat(file, notes, moments);
}

function inSeconds(file: MidiFile): PlayedNote[] {
  const tempos = file.tempos[0]?.tick === 0 ? file.tempos : [{ tick: 0, bpm: 120 }, ...file.tempos];
  let seconds = 0;
  const marks = tempos.map((tempo, i) => {
    const before = tempos[i - 1];
    if (before) seconds += (((tempo.tick - before.tick) / file.ppq) * 60) / before.bpm;
    return { ...tempo, seconds };
  });
  const at = (tick: number) => {
    let low = 0;
    let high = marks.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (marks[middle].tick <= tick) low = middle;
      else high = middle - 1;
    }
    return marks[low].seconds + (((tick - marks[low].tick) / file.ppq) * 60) / marks[low].bpm;
  };
  return file.notes.map((note) => ({
    onset: note.tick / file.ppq,
    end: Math.max(note.endTick, note.tick + 1) / file.ppq,
    onsetSeconds: at(note.tick),
    endSeconds: at(Math.max(note.endTick, note.tick + 1)),
    midi: note.midi,
    velocity: note.velocity,
    stream: `${note.track}:${note.channel}`,
  }));
}

/** Nearly every note of a notated file sits exactly on a 16th, 32nd or triplet. */
function isNotated(file: MidiFile): boolean {
  const ticks = new Set(file.notes.map((note) => note.tick));
  // Rounding to whole ticks moves triplets by up to half a tick.
  const slack = Math.max(0.51, file.ppq / 240) / file.ppq;
  const fits = (beat: number, step: number) => {
    const miss = Math.abs(beat / step - Math.round(beat / step)) * step;
    return miss <= slack;
  };
  let fine = 0;
  let plain = 0;
  for (const tick of ticks) {
    const beat = tick / file.ppq;
    const onPlain = fits(beat, 1 / 4) || fits(beat, 1 / 3);
    if (onPlain) plain++;
    if (onPlain || fits(beat, 1 / 8) || fits(beat, 1 / 6)) fine++;
  }
  return fine >= ticks.size * 0.9 && plain >= ticks.size * 0.6;
}

/** How far the playing sits behind the file's beat, or null when it does not follow it at all. */
function beatOffset(onsets: number[], bpm: number): number | null {
  let best = { strength: 0, offset: 0 };
  for (const parts of [2, 3, 4]) {
    let x = 0;
    let y = 0;
    for (const onset of onsets) {
      x += Math.cos(2 * Math.PI * parts * onset);
      y += Math.sin(2 * Math.PI * parts * onset);
    }
    const strength = Math.hypot(x, y) / onsets.length;
    if (strength > best.strength)
      best = { strength, offset: Math.atan2(y, x) / (2 * Math.PI * parts) };
  }
  if (best.strength < 0.3 + 1 / Math.sqrt(onsets.length)) return null;
  // A player following the click is this many seconds late at most. More means that the speeds
  // agree by chance and the recording started somewhere between two beats.
  if ((Math.abs(best.offset) * 60) / bpm > 0.045) return null;
  return best.offset;
}

function onFileBeat(file: MidiFile, notes: PlayedNote[], kind: TimingKind): Timing {
  const units = (tick: number) => Math.round((tick / file.ppq) * QUARTER);
  const bars = barsFromFile(file, Math.max(...notes.map((note) => note.end)) * QUARTER);
  const tempos = file.tempos.map(({ tick, bpm }) => ({ at: units(tick), bpm }));

  // Empty bars before the first note are a count-in, not music.
  const first = notes[0].onset * QUARTER + QUARTER / 8;
  const skip = Math.max(
    0,
    bars.findIndex((bar) => bar.start + bar.length > first),
  );
  const cut = bars[skip].start;
  for (const bar of bars) bar.start -= cut;
  for (const note of notes) {
    note.onset = Math.max(0, note.onset - cut / QUARTER);
    note.end -= cut / QUARTER;
  }
  return {
    kind,
    notes,
    bars: bars.slice(skip),
    tempos: tempos.map((tempo) => ({ at: Math.max(0, tempo.at - cut), bpm: tempo.bpm })),
    skipped: cut,
  };
}

function barsFromFile(file: MidiFile, end: number): Bar[] {
  const changes = file.timeSignatures
    .map(({ tick, beats, beatType }) => ({
      // Whole 32nds, so that a bar cut short by a change can still be written.
      at: Math.round(((tick / file.ppq) * QUARTER) / 3) * 3,
      beats,
      beatType,
    }))
    .filter(({ beats, beatType }) => beatType <= 32 && (beats * 4 * QUARTER) / beatType >= 3);
  if (changes[0]?.at !== 0) changes.unshift({ at: 0, beats: 4, beatType: 4 });
  const signatures = changes.filter((change, i) => changes[i + 1]?.at !== change.at);
  const lengthOf = (s: (typeof signatures)[number]) => (s.beats * 4 * QUARTER) / s.beatType;

  const bars: Bar[] = [];
  signatures.forEach((signature, i) => {
    const next = signatures[i + 1];
    const until = Math.min(next?.at ?? Infinity, Math.max(end, 1));
    const { beats, beatType } = signature;
    // Notation programs write an upbeat as one short bar with a time signature of its own.
    if (i === 0 && next && next.at === lengthOf(signature) && next.at < lengthOf(next)) {
      bars.push({
        start: 0,
        length: next.at,
        beats: next.beats,
        beatType: next.beatType,
        implicit: true,
      });
      return;
    }
    for (let start = signature.at; start < until - 0.5; start += lengthOf(signature)) {
      const length = Math.min(lengthOf(signature), (next?.at ?? Infinity) - start);
      bars.push({
        start,
        length,
        beats,
        beatType,
        ...(length < lengthOf(signature) && { implicit: true }),
      });
    }
  });
  return bars;
}

function onFoundBeat(file: MidiFile, notes: PlayedNote[], groups: PlayedNote[][]): Timing {
  const loudness = groups.reduce((sum, g) => sum + g[0].velocity, 0) / groups.length;
  const middle = median(notes.map((note) => note.midi));
  const usual = median(notes.map((note) => note.endSeconds - note.onsetSeconds));
  const lowest = groups.map((group) => Math.min(...group.map((note) => note.midi)));
  /** A bass note: low, and lower than everything struck around it. */
  const isBass = lowest.map(
    (midi, i) => midi < middle - 5 && midi <= Math.min(...lowest.slice(Math.max(0, i - 3), i + 4)),
  );
  const moments = groups.map((group, i): Moment => {
    const longest = Math.max(...group.map((note) => note.endSeconds - note.onsetSeconds));
    return {
      seconds: group.reduce((sum, note) => sum + note.onsetSeconds, 0) / group.length,
      weight:
        0.5 +
        0.15 * Math.min(4, group.length - 1) +
        (isBass[i] ? 0.4 : 0) +
        0.3 * Math.min(2, Math.max(0, Math.log2(longest / usual))) +
        0.2 * Math.min(1.5, group[0].velocity / loudness),
    };
  });
  const beats = trackBeats(moments);
  const warp = beatWarp(beats);
  for (const note of notes) {
    note.onset = Math.max(0, warp(note.onsetSeconds));
    note.end = Math.max(note.onset + 0.02, warp(note.endSeconds));
  }

  const accents = beats.map(() => 0);
  let bass = -1;
  groups.forEach((_, i) => {
    const at = warp(moments[i].seconds);
    const beat = Math.round(at);
    // The harmony tends to change at the barline, so a new bass note counts extra.
    const newBass = isBass[i] && lowest[i] !== bass;
    if (isBass[i]) bass = lowest[i];
    if (Math.abs(at - beat) < 0.15 && beat < accents.length)
      accents[beat] += moments[i].weight + (newBass ? 0.4 : 0);
  });
  const stated = file.timeSignatures.find((s) => s.beatType === 4 && s.beats !== 4);
  const guess = guessBar(accents);
  const { beats: perBar, upbeat } = stated ? { beats: stated.beats, upbeat: 0 } : guess;

  const end = Math.max(...notes.map((note) => note.end)) * QUARTER;
  const bars: Bar[] = [];
  const shape = { beats: perBar, beatType: 4 };
  if (upbeat) bars.push({ ...shape, start: 0, length: upbeat * QUARTER, implicit: true });
  for (let start = upbeat * QUARTER; start < end - 1 || !bars.length; start += perBar * QUARTER)
    bars.push({ ...shape, start, length: perBar * QUARTER });
  const bpm = 60 / median(beats.slice(1).map((beat, i) => beat - beats[i]));
  return { kind: "free", notes, bars, tempos: [{ at: 0, bpm: Math.round(bpm) }], skipped: 0 };
}
