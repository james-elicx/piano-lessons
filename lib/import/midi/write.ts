import { signatureAlter, type Key, type Pitch } from "./key.ts";
import { writeBar, type Symbol, type Timed } from "./notation.ts";
import { isCompound, QUARTER, type Bar } from "./units.ts";

export interface Head {
  pitch: Pitch;
  /** 1 to 127. Left out where the printed dynamics should decide. */
  velocity?: number;
  finger?: number;
}

export interface Chord extends Timed {
  heads: Head[];
  graces?: Head[];
  staccato?: boolean;
}

export type Clef = "treble" | "bass";

export interface Direction {
  /** Position in units from the piece start. */
  at: number;
  /** Quarter notes per minute. */
  tempo?: number;
  /** Print the metronome mark, not only the playback tempo. */
  printTempo?: boolean;
  words?: string;
  /** p, mf... printed between the staves. */
  dynamic?: string;
}

export interface WrittenBar extends Bar {
  number: string;
  /** Set where the key changes, and on the first bar. */
  key?: Key;
  /** Right-hand and left-hand clef from this bar on. */
  clefs: [Clef, Clef];
  repeatStart?: boolean;
  repeatEnd?: boolean;
  /** First or second ending covering exactly this bar. */
  ending?: 1 | 2;
}

export interface WrittenPiece {
  title: string;
  composer?: string;
  bars: WrittenBar[];
  /** Right hand upper and lower, then left hand upper and lower. */
  voices: [Chord[], Chord[], Chord[], Chord[]];
  directions: Direction[];
}

const VOICE_NUMBERS = [1, 2, 5, 6];
const escape = (text: string) =>
  text
    // Control characters are not allowed in XML at all.
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const ACCIDENTALS: Record<string, string> = {
  "-2": "flat-flat",
  "-1": "flat",
  "0": "natural",
  "1": "sharp",
  "2": "double-sharp",
};

/** Writes a piano piece as MusicXML: one part, two staves, up to two voices on each. */
export function writeMusicXml(piece: WrittenPiece): string {
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
    '<score-partwise version="4.0">',
    `<work><work-title>${escape(piece.title)}</work-title></work>`,
  ];
  if (piece.composer)
    out.push(
      `<identification><creator type="composer">${escape(piece.composer)}</creator></identification>`,
    );
  out.push(
    '<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>',
    '<part id="P1">',
  );
  // Each voice is walked once, so long pieces stay fast.
  const walkers = piece.voices.map((chords) => barWalker(chords));
  const directions = [...piece.directions].sort((a, b) => a.at - b.at);
  let previous: WrittenBar | undefined;
  let fifths = 0;
  for (const bar of piece.bars) {
    fifths = bar.key?.fifths ?? fifths;
    out.push(`<measure number="${bar.number}"${bar.implicit ? ' implicit="yes"' : ""}>`);
    if (bar.repeatStart || (bar.ending && !bar.repeatStart)) {
      const ending = bar.ending
        ? `<ending number="${bar.ending}" type="start">${bar.ending}.</ending>`
        : "";
      const repeat = bar.repeatStart ? '<repeat direction="forward"/>' : "";
      const style = bar.repeatStart ? "<bar-style>heavy-light</bar-style>" : "";
      out.push(`<barline location="left">${style}${ending}${repeat}</barline>`);
    }
    out.push(attributes(bar, previous));
    while (directions[0] && directions[0].at < bar.start + bar.length)
      out.push(direction(directions.shift()!, bar));
    out.push(notes(bar, walkers, fifths));
    if (bar.repeatEnd || bar.ending || bar === piece.bars.at(-1)) {
      const type = bar.ending === 2 ? "discontinue" : "stop";
      const ending = bar.ending ? `<ending number="${bar.ending}" type="${type}"/>` : "";
      const repeat = bar.repeatEnd ? '<repeat direction="backward"/>' : "";
      out.push(
        `<barline location="right"><bar-style>light-heavy</bar-style>${ending}${repeat}</barline>`,
      );
    }
    out.push("</measure>");
    previous = bar;
  }
  out.push("</part>", "</score-partwise>");
  return out.filter(Boolean).join("\n") + "\n";
}

function barWalker(chords: Chord[]) {
  let index = 0;
  return (bar: Bar): Chord[] => {
    while (index < chords.length && chords[index].end <= bar.start) index++;
    let end = index;
    while (end < chords.length && chords[end].start < bar.start + bar.length) end++;
    return chords.slice(index, end);
  };
}

function attributes(bar: WrittenBar, previous?: WrittenBar): string {
  const parts: string[] = [];
  if (!previous) parts.push(`<divisions>${QUARTER}</divisions>`);
  if (bar.key)
    parts.push(
      `<key><fifths>${bar.key.fifths}</fifths><mode>${bar.key.minor ? "minor" : "major"}</mode></key>`,
    );
  if (!previous || previous.beats !== bar.beats || previous.beatType !== bar.beatType)
    parts.push(`<time><beats>${bar.beats}</beats><beat-type>${bar.beatType}</beat-type></time>`);
  if (!previous) parts.push("<staves>2</staves>");
  bar.clefs.forEach((clef, staff) => {
    if (previous?.clefs[staff] === clef) return;
    const [sign, line] = clef === "treble" ? ["G", 2] : ["F", 4];
    parts.push(`<clef number="${staff + 1}"><sign>${sign}</sign><line>${line}</line></clef>`);
  });
  return parts.length ? `<attributes>${parts.join("")}</attributes>` : "";
}

const round = (value: number) => String(Math.round(value * 100) / 100);

function direction({ at, tempo, printTempo, words, dynamic }: Direction, bar: Bar): string {
  const offset = Math.max(0, at - bar.start);
  const out: string[] = [];
  if (offset) out.push(`<forward><duration>${offset}</duration></forward>`);
  const wordsXml = words ? `<direction-type><words>${escape(words)}</words></direction-type>` : "";
  const sound = tempo ? `<sound tempo="${round(tempo)}"/>` : "";
  if (tempo && printTempo) {
    const beat = isCompound(bar) ? 1.5 : bar.beatType === 2 ? 2 : 1;
    const unit = beat === 2 ? "half" : "quarter";
    const dot = beat === 1.5 ? "<beat-unit-dot/>" : "";
    out.push(
      `<direction placement="above" directive="yes">${wordsXml}<direction-type><metronome><beat-unit>${unit}</beat-unit>${dot}<per-minute>${Math.round(tempo / beat)}</per-minute></metronome></direction-type><staff>1</staff>${sound}</direction>`,
    );
  } else if (words)
    out.push(`<direction placement="above">${wordsXml}<staff>1</staff>${sound}</direction>`);
  else if (sound) out.push(sound);
  if (dynamic)
    out.push(
      `<direction placement="below"><direction-type><dynamics><${dynamic}/></dynamics></direction-type><staff>1</staff></direction>`,
    );
  if (offset) out.push(`<backup><duration>${offset}</duration></backup>`);
  return out.join("");
}

type Walker = (bar: Bar) => Chord[];

function notes(bar: WrittenBar, walkers: Walker[], fifths: number): string {
  const out: string[] = [];
  for (const staff of [0, 1]) {
    const voices = [0, 1].map((voice) => {
      const chords = walkers[staff * 2 + voice](bar);
      return voice === 1 && !chords.length ? [] : writeBar(chords, bar);
    });
    const accidentals = chooseAccidentals(voices.flat(), fifths);
    const both = voices[1].length > 0;
    voices.forEach((symbols, voice) => {
      if (!symbols.length) return;
      if (out.length) out.push(`<backup><duration>${bar.length}</duration></backup>`);
      for (const symbol of symbols)
        out.push(
          symbol.chord
            ? chordXml(symbol, symbol.chord, staff, voice, both, accidentals)
            : restXml(symbol, staff, voice),
        );
    });
  }
  return out.join("\n");
}

/** Which heads need a printed accidental, reading both voices of a staff from left to right. */
function chooseAccidentals(symbols: Symbol<Chord>[], fifths: number): Set<Head> {
  const printed = new Set<Head>();
  const current = new Map<string, number>();
  const see = (head: Head) => {
    const { step, octave, alter } = head.pitch;
    const line = `${step}${octave}`;
    if ((current.get(line) ?? signatureAlter(step, fifths)) === alter) return;
    printed.add(head);
    current.set(line, alter);
  };
  for (const symbol of [...symbols].sort((a, b) => a.start - b.start)) {
    // A note tied over the barline keeps its accidental without printing or lending it.
    if (!symbol.chord || symbol.tieStop) continue;
    symbol.chord.graces?.forEach(see);
    symbol.chord.heads.forEach(see);
  }
  return printed;
}

function rhythmXml(symbol: Symbol<Chord>) {
  const triplet = symbol.triplet
    ? `<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>${symbol.triplet.normalType}</normal-type></time-modification>`
    : "";
  return { type: `<type>${symbol.type}</type>${"<dot/>".repeat(symbol.dots)}`, triplet };
}

function tupletXml(symbol: Symbol<Chord>) {
  const { triplet } = symbol;
  if (!triplet) return "";
  const bracket = triplet.bracket ? "yes" : "no";
  return (
    (triplet.start ? `<tuplet type="start" number="1" bracket="${bracket}"/>` : "") +
    (triplet.stop ? '<tuplet type="stop" number="1"/>' : "")
  );
}

function restXml(symbol: Symbol<Chord>, staff: number, voice: number): string {
  const { type, triplet } = rhythmXml(symbol);
  const tuplet = tupletXml(symbol);
  // The lower voice comes and goes; only the upper one shows its rests.
  const hidden = voice === 1 && !symbol.triplet ? ' print-object="no"' : "";
  return [
    `<note${hidden}><rest${symbol.wholeBarRest ? ' measure="yes"' : ""}/><duration>${symbol.length}</duration>`,
    `<voice>${VOICE_NUMBERS[staff * 2 + voice]}</voice>${symbol.wholeBarRest ? "" : type}${triplet}`,
    `<staff>${staff + 1}</staff>${tuplet ? `<notations>${tuplet}</notations>` : ""}</note>`,
  ].join("");
}

function pitchXml({ step, alter, octave }: Pitch) {
  return `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch>`;
}

/** MusicXML gives loudness as a percentage of forte, which it sets at velocity 90. */
const dynamicsAttribute = (velocity?: number) =>
  velocity ? ` dynamics="${round((velocity / 90) * 100)}"` : "";

function chordXml(
  symbol: Symbol<Chord>,
  chord: Chord,
  staff: number,
  voice: number,
  bothVoices: boolean,
  accidentals: Set<Head>,
): string {
  const { type, triplet } = rhythmXml(symbol);
  const voiceXml = `<voice>${VOICE_NUMBERS[staff * 2 + voice]}</voice>`;
  const stem = bothVoices ? `<stem>${voice === 0 ? "up" : "down"}</stem>` : "";
  // Under the staff Verovio prints numbers across the stems, so only a lower line goes there.
  const placement = voice === 1 ? "below" : "above";
  const accidental = (head: Head) =>
    accidentals.has(head) && !symbol.tieStop
      ? `<accidental>${ACCIDENTALS[head.pitch.alter]}</accidental>`
      : "";
  const out: string[] = [];
  if (!symbol.tieStop)
    for (const grace of chord.graces ?? [])
      out.push(
        `<note${dynamicsAttribute(grace.velocity)}><grace slash="yes"/>${pitchXml(grace.pitch)}${voiceXml}<type>eighth</type>${accidental(grace)}<staff>${staff + 1}</staff></note>`,
      );
  chord.heads.forEach((head, i) => {
    const notations = [
      symbol.tieStop ? '<tied type="stop"/>' : "",
      symbol.tieStart ? '<tied type="start"/>' : "",
      i === 0 ? tupletXml(symbol) : "",
      head.finger && !symbol.tieStop
        ? `<technical><fingering placement="${placement}">${head.finger}</fingering></technical>`
        : "",
      i === 0 && chord.staccato && !symbol.tieStop && !symbol.tieStart
        ? "<articulations><staccato/></articulations>"
        : "",
    ].join("");
    out.push(
      [
        `<note${dynamicsAttribute(head.velocity)}>${i ? "<chord/>" : ""}${pitchXml(head.pitch)}`,
        `<duration>${symbol.length}</duration>`,
        symbol.tieStop ? '<tie type="stop"/>' : "",
        symbol.tieStart ? '<tie type="start"/>' : "",
        voiceXml,
        type,
        accidental(head),
        triplet,
        stem,
        `<staff>${staff + 1}</staff>`,
        i === 0 ? symbol.beams.map((b, n) => `<beam number="${n + 1}">${b}</beam>`).join("") : "",
        notations ? `<notations>${notations}</notations>` : "",
        "</note>",
      ].join(""),
    );
  });
  return out.join("\n");
}
