import type { Finger } from "@/lib/score/types";
import { childrenOf, find, numberOf, textOf, toNumber } from "./dom";
import type { PlayedPart } from "./parts";
import { commonTicks, writtenLength } from "./rhythm";
import { jumpFromWords, tempoFromWords } from "./words";
import type { WrittenMeasure, WrittenNote, WrittenPiece } from "./written";

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const LETTERS = "CDEFGAB";
/** Steps of the scale that go with each number of semitones, when <diatonic> is missing. */
const DIATONIC = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];
const DEFAULT_VELOCITY = 0.65;
const DYNAMICS: Record<string, number> = {
  pppppp: 0.12,
  ppppp: 0.14,
  pppp: 0.16,
  ppp: 0.2,
  pp: 0.3,
  p: 0.41,
  mp: 0.52,
  mf: 0.64,
  f: 0.76,
  ff: 0.88,
  fff: 0.96,
  ffff: 1,
  fffff: 1,
  ffffff: 1,
  fp: 0.41,
};
/** MusicXML gives loudness as a percentage of MIDI velocity 90. */
const loudness = (percent: number) => Math.min(1, Math.max(0.05, (percent * 0.9) / 127));

interface Loudness {
  measure: number;
  tick: number;
  staff: number;
  value: number;
}

export function readPiece(parts: PlayedPart[]): WrittenPiece {
  const ticksPerQuarter = commonTicks(parts.map((part) => part.el));
  const piece: WrittenPiece = {
    ticksPerQuarter,
    measures: [],
    hasTempo: false,
    transposedBy: 0,
    outOfRange: 0,
  };
  parts.forEach((part, index) => new PartReader(piece, part, index).read());
  piece.hasTempo = piece.measures.some((measure) => measure.tempos.some((t) => !t.fromWords));
  for (const measure of piece.measures) {
    measure.notes.sort((a, b) => a.tick - b.tick || a.midi - b.midi);
    measure.tempos.sort((a, b) => a.tick - b.tick);
  }
  return piece;
}

function emptyMeasure(el: Element): WrittenMeasure {
  return {
    sourceId: el.getAttribute("id") ?? "",
    number: el.getAttribute("number") ?? "",
    implicit: el.getAttribute("implicit") === "yes",
    length: 0,
    nominal: null,
    notes: [],
    tempos: [],
    time: null,
    keys: [],
    repeatStart: false,
    repeatEnd: null,
    ending: null,
    endingStart: false,
    rehearsal: false,
    strongEnd: false,
    strongStart: false,
    segno: null,
    coda: null,
    codaTick: 0,
    toCoda: null,
    fine: false,
    jump: null,
  };
}

/** Walks one part from start to end, adding what it finds to the shared bars. */
class PartReader {
  private readonly ticks: number;
  private divisions = 1;
  /** Length of a full bar in ticks, or null before any time signature and in free time. */
  private nominal: number | null = null;
  private readonly transpose = new Map<number, { semitones: number; steps: number }>();
  private readonly loudness: Loudness[] = [];
  private readonly notes: { measure: number; note: WrittenNote }[] = [];
  private openEnding: { numbers: number[]; from: number } | null = null;

  // State of the bar being read.
  private measure!: WrittenMeasure;
  private index = 0;
  /** Position by the durations in the file. */
  private cursor = 0;
  /** Position by exact tuplet lengths. Differs from `cursor` only when the file rounds tuplets. */
  private exact = 0;
  private rounded = false;
  private content = 0;
  private chordStart = 0;
  private chord: { note: WrittenNote; fingers: number[] }[] = [];
  private graces: WrittenNote[][] = [];
  private lastStart = new Map<string, number>();

  constructor(
    private readonly piece: WrittenPiece,
    private readonly part: PlayedPart,
    private readonly partIndex: number,
  ) {
    this.ticks = piece.ticksPerQuarter;
  }

  read(): void {
    childrenOf(this.part.el, "measure").forEach((el, index) => {
      this.index = index;
      this.measure = this.piece.measures[index] ??= emptyMeasure(el);
      this.readMeasure(el);
    });
    this.dropUnclosedEnding();
    this.applyLoudness();
  }

  /** The last ending is sometimes never closed. Only its first bar is certain to belong to it. */
  private dropUnclosedEnding(): void {
    if (!this.openEnding) return;
    for (let i = this.openEnding.from + 1; i <= this.index; i++)
      this.piece.measures[i].ending = null;
    this.openEnding = null;
  }

  private readMeasure(el: Element): void {
    this.cursor = this.exact = this.content = this.chordStart = 0;
    this.rounded = false;
    this.lastStart.clear();
    if (this.openEnding) this.measure.ending = this.openEnding.numbers;

    for (const child of childrenOf(el)) {
      if (child.localName === "note") this.readNote(child);
      else if (child.localName === "backup") this.move(-(numberOf(child, "duration") ?? 0));
      else if (child.localName === "forward") this.move(numberOf(child, "duration") ?? 0);
      else if (child.localName === "attributes") this.readAttributes(child);
      else if (child.localName === "direction") this.readDirection(child);
      else if (child.localName === "sound") this.readSound(child, this.positionOf(child), 0);
      else if (child.localName === "barline") this.readBarline(child);
    }
    this.endChord();
    this.placeGraces();

    const { measure, nominal } = this;
    let length = this.content || nominal || 4 * this.ticks;
    if (nominal !== null && Math.abs(length - nominal) < this.ticks / 32) length = nominal;
    measure.nominal ??= nominal;
    // An empty bar in one hand says nothing about how long the bar is in the other.
    if (this.content || !measure.length) measure.length = Math.max(measure.length, length);
  }

  /** Where a direction or sound applies. Its offset can point back or ahead. */
  private positionOf(el: Element): number {
    return Math.max(0, this.cursor + this.toTicks(numberOf(el, "offset") ?? 0));
  }

  private toTicks(duration: number): number {
    return Math.round((duration * this.ticks) / this.divisions);
  }

  private move(duration: number): void {
    this.endChord();
    this.placeGraces();
    this.advance(this.toTicks(duration));
    this.exact = this.cursor = this.settle(this.cursor);
  }

  private advance(by: number): void {
    this.cursor = Math.max(0, this.cursor + by);
    if (by > 0) this.content = Math.max(this.content, this.cursor);
  }

  /** After rounded tuplets the file's own sums are slightly off, so pull them back to the grid. */
  private settle(tick: number): number {
    if (!this.rounded) return tick;
    const grid = this.ticks / 16;
    const near = Math.round(tick / grid) * grid;
    return Math.abs(near - tick) < this.ticks * 0.015 ? near : tick;
  }

  private readNote(el: Element): void {
    const inChord = find(el, "chord") !== null;
    const isGrace = find(el, "grace") !== null;
    if (!inChord) this.endChord();

    if (isGrace) {
      const note = find(el, "cue") ? null : this.makeNote(el, 0, 0, true);
      if (!note) return;
      if (inChord && this.graces.length) this.graces[this.graces.length - 1].push(note);
      else this.graces.push([note]);
      this.chord.push({ note, fingers: fingersOf(el) });
      return;
    }

    const written = writtenLength(el);
    const given = numberOf(el, "duration") || null;
    const exact = written && Math.round((written.top * this.ticks) / written.bottom);
    const rest = find(el, "rest");
    const fullRest = rest?.getAttribute("measure") === "yes" && this.nominal !== null;
    const missing = (fullRest && this.nominal) || exact || 0;
    let duration = given === null ? missing : this.toTicks(given);
    const nominal = duration;
    const unit = this.ticks / this.divisions;

    if (!inChord) {
      this.placeGraces();
      if (!written?.tuplet) this.cursor = this.settle(this.cursor);
      const drift = Math.abs(this.exact - this.cursor);
      if (!written?.tuplet || drift > Math.max(unit, this.ticks * 0.03)) this.exact = this.cursor;
      this.chordStart = this.exact;
    }
    if (written?.tuplet && exact && duration !== exact) {
      if (Math.abs(exact - duration) < unit && Math.abs(exact - duration) < exact / 5) {
        duration = exact;
        this.rounded = true;
      }
    }

    if (!rest && !find(el, "cue") && find(el, "pitch") && duration > 0) {
      const note = this.makeNote(el, this.chordStart, duration, false);
      if (note) {
        this.chord.push({ note, fingers: fingersOf(el) });
        this.lastStart.set(note.voice, note.tick);
      }
    }
    if (inChord) return;

    // Some exporters write every full-bar rest as a whole rest, whatever the time signature.
    const step = fullRest && !this.measure.implicit ? Math.min(nominal, this.nominal!) : nominal;
    this.exact = this.chordStart + duration;
    this.advance(step);
  }

  private makeNote(
    el: Element,
    tick: number,
    duration: number,
    grace: boolean,
  ): WrittenNote | null {
    const step = textOf(el, "pitch", "step").toUpperCase();
    const octave = numberOf(el, "pitch", "octave");
    // A hidden note has nothing on the page to follow.
    if (!(step in STEPS) || octave === null || el.getAttribute("print-object") === "no")
      return null;
    const staff = Math.max(1, numberOf(el, "staff") ?? 1);
    const alter = Math.round(numberOf(el, "pitch", "alter") ?? 0);
    const shift = this.transpose.get(staff) ?? this.transpose.get(0);
    const pitch = soundingPitch(step, alter, octave, shift);
    if (pitch.midi < 21 || pitch.midi > 108) {
      this.piece.outOfRange += 1;
      return null;
    }
    const ties = tiesOf(el);
    const own = toNumber(el.getAttribute("dynamics"));
    return {
      sourceId: el.getAttribute("id") ?? "",
      tick,
      duration,
      ...pitch,
      part: this.partIndex,
      staff,
      voice: textOf(el, "voice") || "1",
      hand: this.part.handOf(staff),
      velocity: own ? loudness(own) : this.noteDynamics(el, staff),
      grace,
      ...ties,
    };
  }

  /** Dynamics attached to a note start there. The rest is filled in by `applyLoudness`. */
  private noteDynamics(el: Element, staff: number): number {
    const mark = find(el, "notations", "dynamics");
    if (mark) this.addDynamics(mark, this.chordStart, staff);
    return 0;
  }

  private addDynamics(mark: Element, tick: number, staff: number): void {
    const value = childrenOf(mark)
      .map((el) => DYNAMICS[el.localName])
      .find((level) => level !== undefined);
    if (value) this.loudness.push({ measure: this.index, tick, staff, value });
  }

  private endChord(): void {
    const { chord } = this;
    if (!chord.length) return;
    this.chord = [];
    for (const { note, fingers } of chord) note.finger = fingers[0] as Finger | undefined;
    // Some files hang all the fingers of a chord on one of its notes.
    const holders = chord.filter(({ fingers }) => fingers.length);
    if (chord.length > 1 && holders.length === 1 && holders[0].fingers.length === chord.length) {
      const fingers = [...holders[0].fingers].sort((a, b) => a - b);
      if (chord[0].note.hand === "left") fingers.reverse();
      [...chord]
        .sort((a, b) => a.note.midi - b.note.midi)
        .forEach(({ note }, i) => (note.finger = fingers[i] as Finger));
    }
    for (const { note } of chord) {
      this.notes.push({ measure: this.index, note });
      this.measure.notes.push(note);
    }
  }

  /** Grace notes are squeezed in just before the note they lead to, which stays on the beat. */
  private placeGraces(): void {
    const groups = this.graces;
    if (!groups.length) return;
    this.endChord();
    this.graces = [];
    const target = this.cursor;
    const before = this.lastStart.get(groups[0][0].voice);
    const room = (before === undefined ? this.ticks : target - before) / 2;
    const unit = Math.max(1, Math.floor(Math.min(this.ticks / 8, room / groups.length)));
    groups.forEach((group, i) => {
      for (const note of group) {
        note.tick = target - unit * (groups.length - i);
        note.duration = unit;
      }
    });
  }

  private readAttributes(el: Element): void {
    const divisions = numberOf(el, "divisions");
    if (divisions && divisions > 0) this.divisions = divisions;

    const fifths = childrenOf(el, "key").map((key) => numberOf(key, "fifths"))[0];
    if (fifths !== undefined && fifths !== null && this.partIndex === 0)
      this.measure.keys.push({
        tick: this.cursor,
        fifths: Math.max(-7, Math.min(7, Math.round(fifths))),
      });

    const time = find(el, "time");
    if (time) {
      const signature = readTime(time);
      this.nominal =
        signature && Math.round((signature.beats * 4 * this.ticks) / signature.beatType);
      if (signature) this.measure.time = signature;
    }

    for (const shift of childrenOf(el, "transpose")) {
      const chromatic = Math.round(numberOf(shift, "chromatic") ?? 0);
      const octaves = Math.round(numberOf(shift, "octave-change") ?? 0);
      const size = Math.abs(chromatic);
      const guess = Math.sign(chromatic) * (DIATONIC[size % 12] + 7 * Math.floor(size / 12));
      this.transpose.set(Number(shift.getAttribute("number") ?? 0), {
        semitones: chromatic + 12 * octaves,
        steps: (numberOf(shift, "diatonic") ?? guess) + 7 * octaves,
      });
      this.piece.transposedBy = chromatic + 12 * octaves;
    }
  }

  private readDirection(el: Element): void {
    this.endChord();
    const { measure } = this;
    const tick = this.positionOf(el);
    const staff = numberOf(el, "staff") ?? 1;
    const sound = find(el, "sound");
    const types = childrenOf(el, "direction-type").flatMap((type) => childrenOf(type));
    const words = types
      .filter((type) => type.localName === "words")
      .map((type) => type.textContent ?? "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    const soundTempo = sound && toNumber(sound.getAttribute("tempo"));
    if (sound) this.readSound(sound, tick, staff);
    for (const type of types) {
      if (type.localName === "metronome" && !soundTempo) this.addTempo(tick, metronome(type));
      else if (type.localName === "dynamics" && !sound?.hasAttribute("dynamics"))
        this.addDynamics(type, tick, staff);
      else if (type.localName === "rehearsal") measure.rehearsal = true;
      else if (type.localName === "segno") this.addSign("segno", tick);
      else if (type.localName === "coda") this.addSign("coda", tick);
    }
    if (!words) return;

    this.addTempo(tick, tempoFromWords(words), true);
    const jump = jumpFromWords(words);
    if (jump.fine) measure.fine = true;
    if (jump.toCoda) measure.toCoda ??= "";
    if (jump.daCapo || jump.dalSegno)
      measure.jump = {
        to: jump.dalSegno ? "segno" : "start",
        target: measure.jump?.target ?? "",
        until: jump.until,
        withRepeats: jump.withRepeats,
      };
  }

  /** A sign after the last note of a bar marks the start of the next one. */
  private addSign(sign: "segno" | "coda", tick: number, id = ""): void {
    const measures = childrenOf(this.part.el, "measure");
    const atEnd = tick > 0 && this.nominal !== null && tick >= this.nominal;
    const next = atEnd ? measures[this.index + 1] : undefined;
    const measure = next
      ? (this.piece.measures[this.index + 1] ??= emptyMeasure(next))
      : this.measure;
    measure[sign] ||= id;
    if (sign === "coda") measure.codaTick = next ? 0 : tick;
  }

  private readSound(el: Element, tick: number, staff: number): void {
    const { measure } = this;
    const get = (name: string) => el.getAttribute(name);
    this.addTempo(tick, toNumber(get("tempo")));
    const dynamics = toNumber(get("dynamics"));
    if (dynamics)
      this.loudness.push({ measure: this.index, tick, staff, value: loudness(dynamics) });
    const segno = get("segno");
    const coda = get("coda");
    const toCoda = get("tocoda");
    if (segno !== null) this.addSign("segno", tick, segno);
    if (coda !== null) this.addSign("coda", tick, coda);
    if (toCoda !== null) measure.toCoda ||= toCoda;
    if (get("fine") !== null && get("fine") !== "no") measure.fine = true;
    if (get("forward-repeat") === "yes") measure.repeatStart = true;
    const dalSegno = get("dalsegno");
    if (dalSegno !== null || get("dacapo") === "yes")
      measure.jump ??= {
        to: dalSegno !== null ? "segno" : "start",
        target: dalSegno ?? "",
        until: null,
        withRepeats: false,
      };
  }

  private addTempo(tick: number, bpm: number | null, fromWords = false): void {
    if (bpm === null || bpm < 5 || bpm > 1000) return;
    const { tempos } = this.measure;
    const same = tempos.find((tempo) => tempo.tick === tick && tempo.fromWords === fromWords);
    if (same) same.bpm = bpm;
    else tempos.push({ tick, bpm, fromWords });
  }

  private readBarline(el: Element): void {
    this.endChord();
    const { measure } = this;
    const left = el.getAttribute("location") === "left";
    if (
      /^(?:light-light|light-heavy|heavy-light|heavy-heavy|heavy)$/.test(textOf(el, "bar-style"))
    ) {
      if (left) measure.strongStart = true;
      else measure.strongEnd = true;
    }

    for (const sign of ["segno", "coda"] as const)
      if (find(el, sign) || el.hasAttribute(sign))
        this.addSign(sign, left ? 0 : (this.nominal ?? 0), el.getAttribute(sign) ?? "");

    const ending = find(el, "ending");
    if (ending) {
      const type = ending.getAttribute("type");
      if (type === "start") {
        measure.ending = endingNumbers(ending);
        this.openEnding = { numbers: measure.ending, from: this.index };
        measure.endingStart = true;
      } else this.openEnding = null;
    }

    const repeat = find(el, "repeat");
    if (repeat?.getAttribute("direction") === "forward") {
      if (!measure.endingStart) this.dropUnclosedEnding();
      measure.repeatStart = true;
    }
    if (repeat?.getAttribute("direction") === "backward") {
      const times = Math.max(2, Math.round(toNumber(repeat.getAttribute("times")) ?? 2));
      const owner = left ? (this.piece.measures[this.index - 1] ?? measure) : measure;
      owner.repeatEnd = times;
      // An ending always finishes at its repeat sign, even if the file forgot to close it.
      this.openEnding = null;
    }
  }

  /**
   * A dynamic is usually printed once between the staves and meant for both, so a staff follows the
   * other one unless it has dynamics of its own.
   */
  private applyLoudness(): void {
    const order = (a: { measure: number; tick: number }, b: { measure: number; tick: number }) =>
      a.measure - b.measure || a.tick - b.tick;
    this.loudness.sort(order);
    const own = new Set(this.loudness.map((mark) => mark.staff));
    const byStaff = new Map<number, WrittenNote[]>();
    const places = new Map<WrittenNote, number>();
    for (const { measure, note } of this.notes) {
      places.set(note, measure);
      const list = byStaff.get(note.staff);
      if (list) list.push(note);
      else byStaff.set(note.staff, [note]);
    }
    for (const [staff, notes] of byStaff) {
      const marks = this.loudness.filter(
        (mark) => mark.staff === staff || mark.staff === 0 || !own.has(staff),
      );
      const place = (note: WrittenNote) => ({ measure: places.get(note)!, tick: note.tick });
      let at = 0;
      let value = DEFAULT_VELOCITY;
      for (const note of notes.sort((a, b) => order(place(a), place(b)))) {
        while (at < marks.length && order(marks[at], place(note)) <= 0) value = marks[at++].value;
        note.velocity ||= value;
      }
    }
  }
}

function soundingPitch(
  step: string,
  alter: number,
  octave: number,
  shift?: { semitones: number; steps: number },
): { midi: number; name: string } {
  const midi = (octave + 1) * 12 + STEPS[step] + alter + (shift?.semitones ?? 0);
  let letter = LETTERS.indexOf(step) + octave * 7;
  let accidental = alter;
  if (shift) {
    letter += shift.steps;
    accidental =
      midi - ((Math.floor(letter / 7) + 1) * 12 + STEPS[LETTERS[((letter % 7) + 7) % 7]]);
  }
  const sign = (accidental < 0 ? "b" : "#").repeat(Math.min(3, Math.abs(accidental)));
  return { midi, name: `${LETTERS[((letter % 7) + 7) % 7]}${sign}${Math.floor(letter / 7)}` };
}

function tiesOf(el: Element): { tieStart: boolean; tieStop: boolean } {
  let types = childrenOf(el, "tie").map((tie) => tie.getAttribute("type"));
  if (!types.length)
    types = childrenOf(el, "notations")
      .flatMap((notations) => childrenOf(notations, "tied"))
      .map((tied) => tied.getAttribute("type"));
  const both = types.includes("continue");
  return { tieStart: both || types.includes("start"), tieStop: both || types.includes("stop") };
}

function fingersOf(el: Element): number[] {
  return childrenOf(el, "notations")
    .flatMap((notations) => childrenOf(notations, "technical"))
    .flatMap((technical) => childrenOf(technical, "fingering"))
    .filter(
      (f) => f.getAttribute("substitution") !== "yes" && f.getAttribute("alternate") !== "yes",
    )
    .map((f) => Number(f.textContent?.match(/[1-5]/)?.[0]))
    .filter((finger) => finger > 0);
}

function readTime(el: Element): { beats: number; beatType: number } | null {
  const beats = childrenOf(el, "beats");
  const types = childrenOf(el, "beat-type");
  const parts = beats.map((beat, i) => ({
    beats: (beat.textContent ?? "").split("+").reduce((sum, n) => sum + (Number(n) || 0), 0),
    type: Number(types[i]?.textContent) || 4,
  }));
  if (!parts.length || parts.some((part) => part.beats <= 0)) return null;
  const beatType = Math.max(...parts.map((part) => part.type));
  return {
    beats: parts.reduce((sum, part) => sum + (part.beats * beatType) / part.type, 0),
    beatType,
  };
}

const BEAT_UNITS: Record<string, number> = {
  breve: 8,
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  "16th": 0.25,
  "32nd": 0.125,
};

/** Quarter notes per minute of a printed metronome mark, or null for "one unit = another". */
function metronome(el: Element): number | null {
  const unit = BEAT_UNITS[textOf(el, "beat-unit")];
  const perMinute = Number(
    textOf(el, "per-minute")
      .match(/\d+(?:[.,]\d+)?/)?.[0]
      .replace(",", "."),
  );
  if (!unit || !perMinute || childrenOf(el, "beat-unit").length > 1) return null;
  const dots = childrenOf(el, "beat-unit-dot").length;
  return Number((perMinute * unit * (2 - 2 ** -dots)).toFixed(3));
}

/** "1, 2", "1.2." and "1-3" all appear in real files. */
function endingNumbers(el: Element): number[] {
  const parse = (text: string) => {
    const numbers: number[] = [];
    for (const [, from, to] of text.matchAll(/(\d+)(?:\.?\s*[-–]\s*(\d+))?/g))
      for (let n = Number(from); n <= Math.min(Number(to ?? from), 99); n++) numbers.push(n);
    return numbers;
  };
  const numbers = parse(el.getAttribute("number") ?? "");
  if (numbers.length) return numbers;
  const printed = parse(el.textContent ?? "");
  return printed.length ? printed : [1];
}
