import { Midi } from "@tonejs/midi";

/** Checks shared by the MIDI and starter tests. They need a DOM. */

export interface Written {
  bar: number;
  /** In quarters from the start of the piece. */
  start: number;
  length: number;
  staff: number;
  voice: string;
  midi: number | null;
  tiedFrom: boolean;
  hidden: boolean;
}

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const TYPES: Record<string, number> = {
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  "16th": 0.25,
  "32nd": 0.125,
};

const parse = (xml: string) => new DOMParser().parseFromString(xml, "application/xml");
const read = (el: Element, path: string) => el.querySelector(path)?.textContent ?? "";

/** Reads MusicXML back, and returns every rule of notation it breaks. */
export function inspect(xml: string): { notes: Written[]; problems: string[]; doc: Document } {
  const doc = parse(xml);
  const problems: string[] = [];
  const notes: Written[] = [];
  if (doc.querySelector("parsererror")) return { notes, problems: ["not well-formed"], doc };
  const divisions = Number(read(doc.documentElement, "divisions"));
  let nominal = 0;
  let barStart = 0;
  const openTies = new Set<string>();
  [...doc.querySelectorAll("measure")].forEach((measure, bar) => {
    const say = (problem: string) => problems.push(`bar ${bar}: ${problem}`);
    const time = measure.querySelector("time");
    if (time)
      nominal = (Number(read(time, "beats")) * 4 * divisions) / Number(read(time, "beat-type"));
    const totals = new Map<string, number>();
    const beams = new Map<string, string>();
    const tuplets = new Map<string, number>();
    let cursor = 0;
    let furthest = 0;
    let chordStart = 0;
    for (const el of measure.children) {
      const duration = Number(read(el, ":scope > duration"));
      if (el.tagName === "backup") cursor -= duration;
      if (el.tagName === "forward") cursor += duration;
      if (cursor < 0) say("backs up past the start");
      if (el.tagName !== "note" || el.querySelector("grace")) continue;
      const voice = read(el, "voice");
      const staff = Number(read(el, "staff"));
      const chord = el.querySelector(":scope > chord") !== null;
      if (!chord) {
        if ((totals.get(voice) ?? 0) !== cursor) say(`voice ${voice} has a gap at ${cursor}`);
        totals.set(voice, cursor + duration);
        chordStart = cursor;
        cursor += duration;
        furthest = Math.max(furthest, cursor);
      }
      const rest = el.querySelector("rest");
      const type = read(el, "type");
      if (!rest?.hasAttribute("measure")) {
        const dots = el.querySelectorAll("dot").length;
        const modification = el.querySelector("time-modification")
          ? Number(read(el, "normal-notes")) / Number(read(el, "actual-notes"))
          : 1;
        const written = TYPES[type] * (dots ? 1.5 : 1) * modification * divisions;
        if (Math.abs(written - duration) > 1e-6) say(`${type} does not last ${duration}`);
      }
      const beam = read(el, 'beam[number="1"]');
      if (!chord) {
        const open = beams.get(voice);
        if (beam === "begin" && open) say("beam inside a beam");
        if ((beam === "continue" || beam === "end") && !open) say("beam without a start");
        if (!beam && open) say("beam broken off");
        beams.set(voice, beam === "begin" || beam === "continue" ? beam : "");
        const inTuplet = tuplets.get(voice) ?? 0;
        const starts = el.querySelectorAll('tuplet[type="start"]').length;
        const stops = el.querySelectorAll('tuplet[type="stop"]').length;
        if (inTuplet + starts > 1) say("tuplet inside a tuplet");
        if (!!el.querySelector("time-modification") !== inTuplet + starts > 0)
          say("triplet outside its bracket");
        tuplets.set(voice, inTuplet + starts - stops);
      }
      const midi = rest
        ? null
        : (Number(read(el, "octave")) + 1) * 12 +
          LETTERS[read(el, "step")] +
          Number(read(el, "alter") || 0);
      const tie = `${voice}:${midi}`;
      const tiedFrom = el.querySelector('tie[type="stop"]') !== null;
      if (tiedFrom && !openTies.delete(`${tie}@${barStart + chordStart}`)) say("tie from nowhere");
      if (el.querySelector('tie[type="start"]'))
        openTies.add(`${tie}@${barStart + chordStart + duration}`);
      notes.push({
        bar,
        start: (barStart + chordStart) / divisions,
        length: duration / divisions,
        staff,
        voice,
        midi,
        tiedFrom,
        hidden: el.getAttribute("print-object") === "no",
      });
    }
    if ([...beams.values()].some(Boolean)) say("beam left open");
    if ([...tuplets.values()].some(Boolean)) say("tuplet left open");
    for (const [voice, total] of totals)
      if (total !== furthest) say(`voice ${voice} lasts ${total}, not ${furthest}`);
    if (measure.getAttribute("implicit") !== "yes" && furthest !== nominal)
      say(`lasts ${furthest}, not ${nominal}`);
    if (measure.getAttribute("implicit") === "yes" && furthest > nominal) say("too long");
    barStart += furthest;
  });
  if (openTies.size) problems.push("a tie leads nowhere");
  return { notes, problems, doc };
}

export interface Played {
  start: number;
  length: number;
  midi: number;
  staff: number;
}

/** Notes with ties joined, sorted by start and pitch. */
export function sounding(notes: Written[]): Played[] {
  const joined: Played[] = [];
  const held = new Map<string, Played>();
  for (const { midi, start, length, staff, voice, tiedFrom } of notes) {
    if (midi === null) continue;
    const key = `${voice}:${midi}`;
    const before = held.get(key);
    if (tiedFrom && before) before.length += length;
    else {
      const note = { start, length, midi, staff };
      joined.push(note);
      held.set(key, note);
    }
  }
  return joined.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

export interface FileOptions {
  tracks: { name?: string; notes: Played[]; channel?: number; program?: number }[];
  bpm?: number;
  time?: [number, number];
  /** Later time signatures, by position in quarters. */
  changes?: { at: number; time: [number, number] }[];
  key?: string;
}

/** Writes a MIDI file from notes in beats. */
export function midiFile({ tracks, bpm, time, changes = [], key }: FileOptions): ArrayBuffer {
  const midi = new Midi();
  const { ppq } = midi.header;
  if (bpm) midi.header.setTempo(bpm);
  if (time)
    midi.header.timeSignatures = [{ at: 0, time }, ...changes].map((change) => ({
      ticks: Math.round(change.at * ppq),
      timeSignature: change.time,
    }));
  if (key) midi.header.keySignatures = [{ ticks: 0, key, scale: "major" }];
  midi.header.update();
  tracks.forEach(({ name, notes, channel, program }, i) => {
    const track = midi.addTrack();
    if (name) track.name = name;
    track.channel = channel ?? i;
    if (program) track.instrument.number = program;
    for (const note of notes)
      track.addNote({
        midi: note.midi,
        ticks: Math.max(0, Math.round(note.start * ppq)),
        durationTicks: Math.max(1, Math.round(note.length * ppq)),
        velocity: 0.6,
      });
  });
  const bytes = midi.toArray();
  return new Uint8Array(bytes).buffer;
}

/** A repeatable stand-in for Math.random. */
export function randomFrom(seed: number) {
  let state = seed * 2654435761 + 1;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
  /** Bell curve around 0. */
  const spread = (width: number) =>
    width * Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next());
  return { next, pick, spread };
}
