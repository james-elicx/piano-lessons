// A PDF from a notation program in, MusicXML and a list of doubts out.
import { type Bar, readSystem, type Running, setTies, setWords } from "./bars.ts";
import { type Layout, layoutOf, type System, Unreadable, type Words } from "./layout.ts";
import { toMusicXml } from "./musicxml.ts";
import { readPages } from "./page.ts";

export interface Reading {
  toXml(names?: { title: string; composer: string }): string;
  /** What the first page says, as far as print tells: the largest line, and the one at the right. */
  names: { title: string; composer: string };
  /** Quarter notes a minute. */
  tempo?: number;
  /** The lines over the first staff. */
  heading: string[];
  bars: Bar[];
  staves: number;
  /** Empty when everything on the page was understood and every bar adds up. */
  doubts: string[];
}

/** Where to go next, how fast, and marks that move notes an octave. */
const JUMP =
  /^(D\.\s?[CS]\.?|D[CS](\s|$)|D[ae]l? (Capo|Segno|capo|segno)|To Coda|Coda$|(al )?Fine\.?$)/;
const SPEED =
  /^\p{Lu}.*(allegr|andant|moderat|adagi|largo|lent|vivac|presto|lively|slow|fast|quick|bright|gent|walking speed|with spirit|expressiv|cantabile)|^(Allegr|Andant|Moderat|Adagi|Larg|Lent|Viv|Vif|Vite|Presto|Lively|Slow|Fast|Quick|Bright|Gent|March time|Stately|Walking speed)/u;
const OCTAVE = /^(8|15)\s?(va|vb|ma|mb)\b/i;

export function readPdf(pdf: Uint8Array): Reading {
  const pages = readPages(pdf);
  const layouts = pages.flatMap((shapes) => layoutOf(shapes) ?? []);
  if (!layouts.length) throw new Unreadable("No staves");
  const doubts: string[] = [];
  const unknown = layouts.reduce((sum, layout) => sum + layout.unknown.length, 0);
  if (unknown) doubts.push(`${unknown} unknown symbols`);

  const systems = layouts.flatMap((layout) => layout.systems.map((system) => ({ layout, system })));
  const staves = Math.max(...systems.map(({ system }) => system.staves.length));
  if (staves > 2) throw new Unreadable("More than two staves");
  const main = systems.filter(({ system }) => system.staves.length === staves);
  // Extra single staves are examples and exercises around the piece.
  if (main.length < systems.length) doubts.push("Some staves stand alone");
  if (layouts.some(({ words }) => words.some(({ text }) => OCTAVE.test(text.trim()))))
    doubts.push("Has an octave sign");
  const between = layouts.some(({ marks, systems: all }) =>
    marks.some(
      ({ name, y }) =>
        name === "octave" &&
        all.some((system) => y > system.staves[0].top && y < system.staves.at(-1)!.bottom),
    ),
  );
  if (between) doubts.push("Has an octave sign between the staves");
  for (const name of ["grace"])
    if (layouts.some(({ marks }) => marks.some((mark) => mark.name === name)))
      doubts.push(`Has ${name}`);

  const running: Running = {
    fifths: 0,
    time: null,
    clefs: [],
    beams: 0,
    written: { fifths: 0, time: "", clefs: [] },
  };
  const parts: { bars: Bar[]; layout: Layout; system: System }[] = [];
  for (const { layout, system } of main)
    parts.push({ layout, system, bars: readSystem(layout, system, running) });
  setTies(parts);
  setWords(
    parts,
    ({ text }, above) =>
      text.length < 40 && (JUMP.test(text.trim()) || (above && SPEED.test(text.trim()))),
  );
  const bars = parts.flatMap((part) => part.bars);
  if (!bars.length) throw new Unreadable("No bars");
  closeEndings(bars);
  if (!running.time) doubts.push("No time signature");
  doubts.push(...barDoubts(bars));
  const [first] = layouts;
  const above = first.words
    .filter(({ y1 }) => y1 < first.systems[0].staves[0].top)
    .sort((a, b) => a.y - b.y);
  const names = namesOf(above, first.systems[0]);
  const tempo = tempoOf(first);
  return {
    toXml: (given = names) => toMusicXml(bars, { ...given, staves, tempo }),
    names,
    tempo,
    heading: above.map(({ text }) => text),
    bars,
    staves,
    doubts,
  };
}

/** Shops and libraries stamp who a copy is for on its first line. */
const STAMP = /cop(y|ies|ying) |downloaded|prohibited/i;

function namesOf(heading: readonly Words[], { staves: [staff], space }: System) {
  const lines = heading.filter(({ text }) => !STAMP.test(text));
  const height = ({ y0, y1 }: Words) => y1 - y0;
  const title = lines.reduce<Words | null>((a, b) => (a && height(a) >= height(b) ? a : b), null);
  const composer = lines.find(
    (line) => line.text !== title?.text && Math.abs(line.x1 - staff.x1) < 2 * space,
  );
  // Print joins some letters, like f and l, into one.
  const plain = (line?: Words | null) => (line?.text ?? "").normalize("NFKC").trim();
  return { title: calm(plain(title)), composer: plain(composer) };
}

/** A title that shouts, in ordinary letters. */
const calm = (title: string) =>
  /\p{Ll}/u.test(title)
    ? title
    : title.toLowerCase().replace(/(?<![\p{L}'’])\p{L}/gu, (letter) => letter.toUpperCase());

/** A quarter note, an equals sign and a number over the first system. */
function tempoOf({ marks, words, systems: [{ staves, space }] }: Layout): number | undefined {
  const note = marks.find(({ name, y }) => name === "tempo-4" && y < staves[0].top);
  if (!note) return undefined;
  const speed = words.find(
    ({ text, x0, y }) =>
      /^=\s*\d+$/.test(text.trim()) &&
      x0 > note.x &&
      x0 < note.x1 + 2 * space &&
      Math.abs(y - note.y1) < space,
  );
  return speed && Number(speed.text.replace(/\D/g, ""));
}

/** A first ending goes on until the repeat, which can be in the next system. */
function closeEndings(bars: readonly Bar[]) {
  bars.forEach((bar, at) => {
    if (!bar.endingStart?.startsWith("1")) return;
    const stop = bars.findIndex((other, i) => i >= at && other.endingStop === bar.endingStart);
    const repeat = bars.findIndex((other, i) => i >= at && other.repeatEnd);
    if (repeat < 0 || repeat > at + 8) bar.problem ??= "A first ending without a repeat";
    else if (stop < repeat) {
      if (stop >= 0) bars[stop].endingStop = null;
      bars[repeat].endingStop = bar.endingStart;
    }
  });
}

/** Bars that do not add up, except for a pickup and what completes it. */
function barDoubts(bars: readonly Bar[]): string[] {
  let meter: number | null = null;
  return bars.flatMap((bar, i) => {
    if (bar.time) meter = (bar.time.beats * 4) / bar.time.beatType;
    if (meter === null || Math.abs(bar.length - meter) < 0.01)
      return bar.problem ? [`Bar ${i + 1}: ${bar.problem}`] : [];
    const previous = bars[i - 1];
    const edge =
      !previous ||
      i === bars.length - 1 ||
      bar.repeatEnd ||
      bar.repeatStart ||
      previous.repeatEnd ||
      bar.endingStop ||
      bar.finalLine ||
      previous.finalLine;
    // A bar can be cut in two by a double bar line, where a new part or verse begins.
    const completes = [bars[i - 1], bars[i + 1]].some(
      (other) => other && Math.abs(other.length + bar.length - meter!) < 0.01 && handsAgree(other),
    );
    // Both hands agree on the short length when nothing is left open but the difference itself.
    const short =
      bar.length < meter && (edge || completes || handsTogether(bar)) && handsAgree(bar);
    return short ? [] : [`Bar ${i + 1}: ${bar.length} beats instead of ${meter}`];
  });
}

/** Both hands play, and are short by as much: a pickup to a new part. */
const handsTogether = (bar: Bar) => new Set(bar.events.map(({ staff }) => staff)).size > 1;

function handsAgree(bar: Bar): boolean {
  const ends = new Map<number, number>();
  for (const { staff, onset, length } of bar.events)
    ends.set(staff, Math.max(ends.get(staff) ?? 0, onset + length));
  return [...ends.values()].every((end) => Math.abs(end - bar.length) < 0.01);
}
