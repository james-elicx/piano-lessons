import type { ImportWarning } from "@/lib/score/types";
import { chooseClefs } from "./midi/clefs.ts";
import { chordsOf, splitHands } from "./midi/hands.ts";
import { findKey, outsideShare, pitchWeights, spell, type Key, type Pitch } from "./midi/key.ts";
import { parseMidi, type MidiFile } from "./midi/parse.ts";
import { pulses, quantise, type OnsetGroup } from "./midi/quantise.ts";
import { readTiming, type Timing } from "./midi/timing.ts";
import {
  cluster,
  QUARTER,
  type Bar,
  type HandIndex,
  type PlayedNote,
  firstPulse,
} from "./midi/units.ts";
import { separateVoices, type StartedNote, type VoiceChord } from "./midi/voices.ts";
import {
  writeMusicXml,
  type Chord,
  type Direction,
  type Head,
  type WrittenBar,
} from "./midi/write.ts";

/**
 * Turns a MIDI file into readable piano notation. MIDI has no written rhythm, hands, voices or
 * spelling, so each is worked out here and the learner is told about the guesses.
 */
export function midiToMusicXml(
  bytes: ArrayBuffer,
  fileName: string,
): { musicxml: string; warnings: ImportWarning[] } {
  const file = parseMidi(bytes);
  const warnings: ImportWarning[] = [];
  choosePianoParts(file, warnings);

  const timing = readTiming(file);
  const { notes } = timing;
  const { hands, guessed } = splitHands(notes, (stream) => file.trackNames[+stream.split(":")[0]]);
  const started = placeOnGrid(timing, hands);
  const { bars } = timing;
  fitBars(bars, started.flat());

  if (timing.kind !== "notated") trimLastChord(bars, started.flat());

  const beats = beatStarts(bars);
  const [rightVoices, leftVoices] = started.map((hand) =>
    separateVoices(hand, {
      pieceEnd: beats[beats.length - 1],
      exact: timing.kind === "notated",
      halfBeat: (at) => halfBeatAt(bars, at),
      nextBeat: (at) => nextAfter(beats, at),
      graceLength: graceLength(timing),
    }),
  );
  const keys = chooseKeys(file, timing, started.flat());
  const voices = spellVoices([...rightVoices, ...leftVoices], keys, bars) as [
    Chord[],
    Chord[],
    Chord[],
    Chord[],
  ];

  if (timing.kind === "to-the-beat")
    warnings.push({
      code: "rhythm-estimated",
      message: "This is a recording of someone playing, so the written rhythm is an estimate.",
    });
  if (timing.kind === "free")
    warnings.push({
      code: "rhythm-estimated",
      message: `This recording has no beat to follow, so the tempo (about ${timing.tempos[0].bpm}), bars and rhythm are estimates.`,
    });
  if (guessed)
    warnings.push({
      code: "hands-guessed",
      message: "The file does not say which hand plays what, so the hands are a best guess.",
    });
  if (timing.kind === "notated" && !timing.tempos.length)
    warnings.push({
      code: "tempo-assumed",
      message: "The file gives no tempo, so it is set to 120 beats a minute.",
    });

  const musicxml = writeMusicXml({
    title: titleOf(file, fileName),
    bars: writtenBars(bars, keys, voices),
    voices,
    directions: tempoMarks(timing),
  });
  return { musicxml, warnings };
}

/** Keeps the piano when a file holds a whole band. */
function choosePianoParts(file: MidiFile, warnings: ImportWarning[]) {
  const streams = [...new Set(file.notes.map((note) => `${note.track}:${note.channel}`))];
  if (streams.length <= 2) return;
  const named = streams.filter((stream) =>
    /\b(right|left|[rl]\.?h\.?|piano)\b/i.test(file.trackNames[+stream.split(":")[0]]),
  );
  const isPiano = (stream: string) => (file.programs.get(stream) ?? 0) < 8;
  const chosen = named.length ? named : streams.filter(isPiano);
  if (!chosen.length)
    warnings.push({
      code: "extra-parts",
      message: `The file has ${streams.length} instruments and no piano, so they are all put on one piano part.`,
    });
  else if (chosen.length < streams.length) {
    const keep = new Set(chosen);
    file.notes = file.notes.filter((note) => keep.has(`${note.track}:${note.channel}`));
    warnings.push({
      code: "extra-parts",
      message: "Only the piano part of this file is used. The other instruments are left out.",
    });
  }
}

/** Local length of a second in units, for timing errors that are the same in seconds at any tempo. */
function unitsPerSecond({ tempos }: Timing) {
  return (at: number) => {
    let bpm = tempos[0]?.bpm ?? 120;
    for (const tempo of tempos) {
      if (tempo.at > at) break;
      bpm = tempo.bpm;
    }
    return (bpm / 60) * QUARTER;
  };
}

const graceLength = (timing: Timing) =>
  timing.kind === "notated" ? QUARTER / 6 : unitsPerSecond(timing)(0) * 0.11;

function placeOnGrid(timing: Timing, hands: HandIndex[]): [StartedNote[], StartedNote[]] {
  const notated = timing.kind === "notated";
  const handed = timing.notes.map((note, i) => ({ ...note, hand: hands[i] }));
  const moments = notated ? cluster(handed, (note) => note.onset, 1 / 120) : chordsOf(handed);

  const groups: OnsetGroup[] = [];
  const members: PlayedNote[][] = [];
  moments.forEach((moment, index) => {
    const at = (moment.reduce((sum, m) => sum + m.onset, 0) / moment.length) * QUARTER;
    for (const hand of [0, 1] as const) {
      const own = moment.filter((note) => note.hand === hand);
      if (!own.length) continue;
      groups.push({ hand, at, moment: index });
      members.push(own);
    }
  });
  const perSecond = unitsPerSecond(timing);
  const { positions } = quantise(groups, timing.bars, {
    spread: notated ? () => 0.35 : (at) => Math.max(0.8, perSecond(at) * 0.025),
    allowMixed: notated,
  });

  const started: [StartedNote[], StartedNote[]] = [[], []];
  members.forEach((notes, g) => {
    for (const note of notes)
      started[groups[g].hand].push({
        start: positions[g],
        playedStart: note.onset * QUARTER,
        playedEnd: note.end * QUARTER,
        midi: note.midi,
        velocity: note.velocity,
      });
  });
  return started;
}

/** Adds a bar when rounding pushed a note past the end, and drops empty ones after the last note. */
function fitBars(bars: Bar[], notes: StartedNote[]) {
  const last = Math.max(...notes.map((note) => note.start));
  let end = bars[bars.length - 1];
  while (end.start + end.length <= last) {
    const { beats, beatType } = end;
    end = {
      start: end.start + end.length,
      length: (beats * 4 * QUARTER) / beatType,
      beats,
      beatType,
    };
    bars.push(end);
  }
  const soundEnd = Math.max(...notes.map((note) => note.playedEnd));
  while (bars.length > 1 && bars[bars.length - 1].start >= Math.max(last + 1, soundEnd - 6))
    bars.pop();
}

/** People let the last chord ring. It should not spill into a bar of its own for that. */
function trimLastChord(bars: Bar[], notes: StartedNote[]) {
  const last = Math.max(...notes.map((note) => note.start));
  const index = bars.findIndex((bar) => bar.start + bar.length > last);
  const { start, length } = bars[index];
  const barline = start + length;
  const end = Math.max(...notes.map((note) => note.playedEnd));
  if (end - barline > length * 0.75) return;
  for (const note of notes) note.playedEnd = Math.min(note.playedEnd, barline);
  bars.length = index + 1;
}

function beatStarts(bars: Bar[]): number[] {
  const starts = pulses(bars).flatMap(({ start, length }) =>
    length === 36 ? [start, start + 12, start + 24] : [start],
  );
  const last = bars[bars.length - 1];
  return [...starts, last.start + last.length];
}

function nextAfter(sorted: number[], at: number): number {
  let low = 0;
  let high = sorted.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] > at) high = middle;
    else low = middle + 1;
  }
  return sorted[low];
}

function halfBeatAt(bars: Bar[], at: number) {
  let low = 0;
  let high = bars.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (bars[middle].start <= at) low = middle;
    else high = middle - 1;
  }
  const half = QUARTER / 2;
  const bar = bars[low];
  const first = bar.start + (firstPulse(bar) % half);
  const from = first + Math.floor((at - first) / half) * half;
  return { from: Math.max(from, bar.start), to: Math.min(from + half, bar.start + bar.length) };
}

function chooseKeys(
  file: MidiFile,
  timing: Timing,
  notes: StartedNote[],
): { at: number; key: Key }[] {
  const weights = pitchWeights(
    notes.map((note) => ({
      midi: note.midi,
      length: (note.playedEnd - note.playedStart) / QUARTER,
    })),
  );
  const found = findKey(weights);
  const stated = file.keySignatures;
  // Many programs write C major when nobody chose a key, so check it against the notes.
  const placeholder =
    stated.every((key) => key.fifths === 0) &&
    outsideShare(weights, 0) > 0.15 &&
    outsideShare(weights, found.fifths) < outsideShare(weights, 0) / 2;
  if (!stated.length || placeholder || timing.kind === "free") return [{ at: 0, key: found }];

  const keys: { at: number; key: Key }[] = [];
  for (const { tick, fifths, minor } of stated) {
    const at = (tick / file.ppq) * QUARTER - timing.skipped;
    // A key signature belongs at a barline.
    const bar = timing.bars.reduce((a, b) =>
      Math.abs(b.start - at) < Math.abs(a.start - at) ? b : a,
    );
    if (keys.at(-1)?.at === bar.start) keys.pop();
    if (keys.at(-1)?.key.fifths !== fifths)
      keys.push({ at: keys.length ? bar.start : 0, key: { fifths, minor } });
  }
  return keys;
}

function spellVoices(
  voices: VoiceChord<StartedNote>[][],
  keys: { at: number; key: Key }[],
  bars: Bar[],
): Chord[][] {
  // One key of the piano keeps one name within a bar, and the surest name wins.
  const names = bars.map(() => new Map<number, Pitch>());
  const spelled = voices.map((voice) => {
    let k = 0;
    let bar = 0;
    return voice.map((chord, i) => {
      while (keys[k + 1] && keys[k + 1].at <= chord.start) k++;
      while (bar + 1 < bars.length && bars[bar + 1].start <= chord.start) bar++;
      const { fifths } = keys[k].key;
      const writeBefore =
        (following?: StartedNote[]) =>
        (note: StartedNote): Head => {
          const next = following?.find(({ midi }) => Math.abs(midi - note.midi) === 1)?.midi;
          const { pitch, sure } = spell(note.midi, fifths, next);
          if (sure) names[bar].set(note.midi, pitch);
          return { pitch, velocity: note.velocity };
        };
      return {
        bar,
        start: chord.start,
        end: chord.end,
        heads: chord.heads.map(writeBefore(voice[i + 1]?.heads)),
        ...(chord.graces && { graces: chord.graces.map(writeBefore(chord.heads)) }),
        ...(chord.staccato && { staccato: true }),
      };
    });
  });
  return spelled.map((voice) =>
    voice.map(({ bar, ...chord }) => {
      for (const head of [...chord.heads, ...(chord.graces ?? [])])
        head.pitch = names[bar].get(head.pitch.midi) ?? head.pitch;
      return chord;
    }),
  );
}

function writtenBars(
  bars: Bar[],
  keys: { at: number; key: Key }[],
  voices: Chord[][],
): WrittenBar[] {
  const pitches = [0, 1].map((staff) => {
    const perBar = bars.map((): number[] => []);
    for (const voice of voices.slice(staff * 2, staff * 2 + 2)) {
      let bar = 0;
      for (const chord of voice) {
        while (bar + 1 < bars.length && bars[bar + 1].start <= chord.start) bar++;
        perBar[bar].push(...chord.heads.map((head) => head.pitch.midi));
      }
    }
    return perBar;
  });
  const right = chooseClefs(pitches[0], "treble");
  const left = chooseClefs(pitches[1], "bass");
  let number = bars[0].implicit && bars.length > 1 ? 0 : 1;
  return bars.map((bar, i) => ({
    ...bar,
    number: String(number++),
    key: keys.find((change) => change.at === bar.start)?.key,
    clefs: [right[i], left[i]],
  }));
}

/** Prints lasting tempos and passes small changes on for playback only. */
function tempoMarks({ tempos, bars }: Timing): Direction[] {
  const last = bars[bars.length - 1];
  const end = last.start + last.length;
  const marks: Direction[] = [];
  const all = tempos.length ? tempos : [{ at: 0, bpm: 120 }];
  const placed = all.filter((tempo, i) => tempo.at < end && all[i + 1]?.at !== tempo.at);
  let current = 0;
  let printed = 0;
  placed.forEach(({ at, bpm }, i) => {
    if (Math.abs(bpm / (current || Infinity) - 1) < 0.02) return;
    current = bpm;
    const lasts = (placed[i + 1]?.at ?? end) - at;
    const printTempo =
      !marks.length || (lasts >= bars[0].length * 2 && Math.abs(bpm / printed - 1) > 0.08);
    if (printTempo) printed = bpm;
    marks.push({ at: marks.length ? at : 0, tempo: bpm, printTempo });
  });
  return marks;
}

function titleOf(file: MidiFile, fileName: string): string {
  const noted = new Set(file.notes.map((note) => note.track));
  const name = noted.has(0) && file.trackNames.length > 1 ? "" : (file.trackNames[0] ?? "");
  const generic =
    /^(untitled|track|piano|grand piano|midi|instrument|staff|new|right|left|tempo|conductor)\b/i;
  if (name.length > 2 && name.length < 80 && !generic.test(name)) return name;
  const fromFile = fileName
    .replace(/\.(midi?|kar|rmi)$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return fromFile ? fromFile[0].toUpperCase() + fromFile.slice(1) : "Untitled";
}
