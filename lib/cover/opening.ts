/** The first notes of a piece, and what else its cover is made of. */
export interface Opening {
  /** Sorted by onset. */
  notes: OpeningNote[];
  /** Quarter-note beats in a bar. */
  bar: number;
  /** A bar counts in threes: waltzes, minuets, jigs. */
  inThrees: boolean;
  minor: boolean;
  /** Quarter notes in a second. */
  pace: number;
}

export interface OpeningNote {
  /** In quarter-note beats, like `length`. */
  onset: number;
  length: number;
  /** Lines and spaces up from C0: its height on the page. */
  step: number;
  left: boolean;
}

/** Long enough for the slowest cover. The rest of a score is not looked at. */
const MOST_BEATS = 48;
const STEPS = "CDEFGAB";
const SEMITONES = [0, 2, 4, 5, 7, 9, 11];

const all = (xml: string, tag: string) =>
  xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"));
const text = (xml: string, tag: string) =>
  new RegExp(`<${tag}(?:\\s[^>]*)?>\\s*([^<]*?)\\s*</${tag}>`).exec(xml)?.[1];
const number = (xml: string, tag: string) => Number(text(xml, tag) ?? 0) || 0;

function pitchOf(note: string): { step: number; midi: number } | null {
  const step = STEPS.indexOf(text(note, "step") ?? "-");
  if (step < 0) return null;
  const octave = number(note, "octave");
  return {
    step: octave * 7 + step,
    midi: octave * 12 + 12 + SEMITONES[step] + Math.round(number(note, "alter")),
  };
}

/**
 * Reads just enough of a MusicXML file, without a parser for XML: the server has none, and a score can
 * be megabytes. Null when there are too few notes for a picture.
 */
export function openingOf(musicxml: string): Opening | null {
  const xml = musicxml.replace(/<!--[\s\S]*?-->/g, "");
  const parts = [...all(xml, "part")].map(([, part]) => part);
  const notes: OpeningNote[] = [];
  for (const [index, part] of parts.entries())
    notes.push(...notesOf(part, parts.length === 2 && index === 1));
  notes.sort((a, b) => a.onset - b.onset || a.step - b.step);
  if (notes.length < 4) return null;

  const beats = (text(xml, "beats") ?? "4").split("+").reduce((sum, part) => sum + Number(part), 0);
  const beatType = number(xml, "beat-type") || 4;
  const tempo = Number(/<sound[^>]*\stempo="([\d.]+)"/.exec(xml)?.[1] ?? 0);
  return {
    notes,
    bar: ((beats || 4) * 4) / beatType,
    inThrees: beats % 3 === 0,
    minor: isMinor(xml, parts),
    pace: (tempo > 0 ? tempo : 100) / 60,
  };
}

function notesOf(part: string, isSecondHand: boolean): OpeningNote[] {
  const notes: OpeningNote[] = [];
  /** Tied notes sound as one. */
  const held = new Map<number, OpeningNote>();
  let divisions = 1;
  let barStart = 0;
  for (const [, bar] of all(part, "measure")) {
    if (barStart > MOST_BEATS) break;
    let at = 0;
    let end = 0;
    let previous = 0;
    for (const [, tag, body] of bar.matchAll(
      /<(attributes|backup|forward|note)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g,
    )) {
      const length = number(body, "duration") / divisions;
      if (tag === "attributes") divisions = number(body, "divisions") || divisions;
      else if (tag === "backup") at -= length;
      else if (tag === "forward") at += length;
      else if (!/<grace\b/.test(body)) {
        const start = /<chord\b/.test(body) ? previous : at;
        if (start === at) {
          previous = at;
          at += length;
        }
        const pitch = pitchOf(body);
        if (!pitch) continue;
        const onset = barStart + start;
        const before = held.get(pitch.midi);
        if (/<tie\s[^>]*"stop"/.test(body) && before) {
          before.length += length;
          continue;
        }
        const left = isSecondHand || text(body, "staff") === "2";
        const note = { onset, length, step: pitch.step, left };
        held.set(pitch.midi, note);
        notes.push(note);
      }
      end = Math.max(end, at);
    }
    barStart += end;
  }
  return notes;
}

/** Few files say it. In the others the last bass note is nearly always the key note. */
function isMinor(xml: string, parts: string[]): boolean {
  if (text(xml, "mode") === "minor") return true;
  const last = parts.flatMap((part) => {
    const bar = part.slice(part.lastIndexOf("<measure"));
    return [...all(bar, "note")].flatMap(([, note]) => pitchOf(note)?.midi ?? []);
  });
  const keyNote = (((number(xml, "fifths") * 7 + 9) % 12) + 12) % 12;
  return last.length > 0 && Math.min(...last) % 12 === keyNote;
}
