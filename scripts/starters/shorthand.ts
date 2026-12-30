import { parsePitch, type Key } from "../../lib/import/midi/key.ts";
import { QUARTER } from "../../lib/import/midi/units.ts";
import {
  writeMusicXml,
  type Chord,
  type Clef,
  type Direction,
  type WrittenBar,
} from "../../lib/import/midi/write.ts";

/**
 * A compact way to type music. Bars are separated by "|", notes by spaces:
 *
 *   G4=1:q   G4 for a quarter, played with finger 1
 *   C4+E4+G4=1,3,5:h.   a chord for a dotted half
 *   G4:q~   tied to the next note
 *   r:e   a rest. te is a triplet eighth.
 *
 * Every bar is checked against the time signature, so a slip in a length cannot get through.
 */
export interface Source {
  title: string;
  composer: string;
  key: Key;
  time: [beats: number, beatType: number];
  /** Quarter notes per minute. */
  tempo: number;
  words?: string;
  /** Printed dynamics by bar, counting from 0 at the first bar typed. */
  dynamics: Record<number, string>;
  /** Length of an upbeat bar in quarters. */
  upbeat?: number;
  clefs?: [Clef, Clef];
  right: string;
  /** A second line below `right`, and below `left`. Rests in these lines are not printed. */
  rightLower?: string;
  left: string;
  leftLower?: string;
  /** Bars, counting from 0, with a repeat sign at the start or the end. */
  repeats?: { start?: number; end: number };
  /** Bars, counting from 0, of the first and second ending. */
  endings?: [first: number, second: number];
  /** Bars cut short to make room for the upbeat, with their length in quarters. */
  shortBars?: Record<number, number>;
}

const LENGTHS: Record<string, number> = { w: 96, h: 48, q: 24, e: 12, s: 6, te: 8, tq: 16 };

function lengthOf(text: string): number {
  const base = LENGTHS[text.replace(".", "")];
  if (!base) throw new Error(`Unknown length: ${text}`);
  return text.endsWith(".") ? base * 1.5 : base;
}

function readLine(line: string, bars: WrittenBar[], title: string): Chord[] {
  const typed = line.split("|").map((bar) => bar.trim());
  if (typed.length !== bars.length)
    throw new Error(`${title}: ${typed.length} bars where ${bars.length} were expected`);
  const chords: Chord[] = [];
  let tied: Chord | null = null;
  typed.forEach((text, i) => {
    let at = bars[i].start;
    for (const token of text.split(/\s+/)) {
      const match = /^([^=:]+)(?:=([\d,]+))?:([a-z]+\.?)(~?)$/.exec(token);
      if (!match) throw new Error(`${title}, bar ${i}: cannot read "${token}"`);
      const [, names, fingers, length, tie] = match;
      const start = at;
      at += lengthOf(length);
      if (names === "r") continue;
      if (tied) {
        const held = tied.heads.map((head) => head.pitch.midi).join();
        const again = names
          .split("+")
          .map((name) => parsePitch(name).midi)
          .join();
        if (held !== again) throw new Error(`${title}, bar ${i}: tie to a different note`);
        tied.end = at;
      } else {
        const heads = names.split("+").map((name, n) => {
          const finger = Number(fingers?.split(",")[n]);
          return { pitch: parsePitch(name), ...(finger && { finger }) };
        });
        chords.push({ start, end: at, heads });
      }
      tied = tie ? chords[chords.length - 1] : null;
    }
    if (at !== bars[i].start + bars[i].length)
      throw new Error(`${title}, bar ${i}: ${at - bars[i].start} units, not ${bars[i].length}`);
  });
  return chords;
}

export function engrave(source: Source): string {
  const [beats, beatType] = source.time;
  const full = (beats * 4 * QUARTER) / beatType;
  const count = source.right.split("|").length;
  let start = 0;
  let number = source.upbeat ? 0 : 1;
  const bars = Array.from({ length: count }, (_, i): WrittenBar => {
    const upbeat = i === 0 ? source.upbeat : undefined;
    const short = upbeat ?? source.shortBars?.[i];
    const length = short ? short * QUARTER : full;
    const bar: WrittenBar = {
      start,
      length,
      beats,
      beatType,
      number: String(number),
      clefs: source.clefs ?? ["treble", "bass"],
      ...(short && { implicit: true }),
      ...(i === 0 && { key: source.key }),
      ...(source.repeats?.start === i && { repeatStart: true }),
      ...(source.repeats?.end === i && { repeatEnd: true }),
      ...(source.endings?.[0] === i && { ending: 1 as const }),
      ...(source.endings?.[1] === i && { ending: 2 as const }),
    };
    start += length;
    // Both endings are the same bar of the piece.
    if (source.endings?.[0] !== i) number++;
    return bar;
  });

  const directions: Direction[] = [
    { at: 0, tempo: source.tempo, printTempo: true, words: source.words },
    ...Object.entries(source.dynamics).map(([bar, dynamic]) => ({ at: bars[+bar].start, dynamic })),
  ];
  const line = (text?: string) => (text ? readLine(text, bars, source.title) : []);
  return writeMusicXml({
    title: source.title,
    composer: source.composer,
    bars,
    voices: [
      line(source.right),
      line(source.rightLower),
      line(source.left),
      line(source.leftLower),
    ],
    directions,
  });
}
